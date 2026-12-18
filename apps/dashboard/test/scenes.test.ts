// Groups with scenes (DESIGN 14.17).

import { afterEach, expect, test } from "bun:test";
import { Broker, type Json, type StoredState } from "@mixion/core";
import { createHub, type DefinitionOf, type Hub, type RemoteObject } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { offerDashboards } from "../server/dashboards";
import { startScenes } from "../server/scenes";
import { changesIn, targetsOf } from "../server/targets";

const cleanUps: (() => void)[] = [];
afterEach(() => {
  for (const action of cleanUps.splice(0).reverse()) action();
});

const WHITE = {
  name: "acme.WhiteLamp",
  version: 1,
  extends: "Lamp@1",
  ins: { colorTemperature: { type: "integer", unit: "K" } },
  outs: { colorTemperature: { type: "integer", unit: "K" } },
} as const;
const BLIND = { name: "acme.Blind", version: 1, ins: { position: "number", speed: "number" }, outs: { position: "number" } } as const;

type Group = RemoteObject<DefinitionOf<"Scenes@1">>;

class House {
  readonly warnings: string[] = [];
  broker: Broker;
  user: Hub;
  /** Everything that the things were told, such as "a brightness=40". */
  told: string[] = [];
  readonly owners = new Map<string, Hub>();

  constructor(stored?: StoredState) {
    const onWarning = (text: string) => this.warnings.push(text);
    this.broker = new Broker({ onWarning, ...(stored && { stored }) });
    cleanUps.push(() => this.broker.close());
    this.user = this.connect("user");
  }
  connect(uid: string): Hub {
    const hub = createHub({ broker: this.broker, uid, onWarning: (text) => this.warnings.push(text) });
    cleanUps.push(() => hub.close());
    return hub;
  }
  /** It does what it is told, as a real one does. */
  async add(uid: string, type: typeof WHITE | typeof BLIND, outs: Record<string, Json>): Promise<string> {
    const hub = this.connect(uid);
    this.owners.set(uid, hub);
    const object = (await hub.share(await hub.defineType(type), { key: "main", name: uid, outs })) as any;
    for (const name of Object.keys(object.definition.ins)) {
      object.port(`ins.${name}`).onChange((value: Json) => {
        this.told.push(`${uid} ${name}=${value}`);
        if (object.definition.outs[name]) object.port(`outs.${name}`).set(value);
      });
    }
    return object.id;
  }
  async things(): Promise<string[]> {
    return [
      await this.add("a", WHITE, { on: true, brightness: 80, colorTemperature: 2700 }),
      await this.add("b", WHITE, { on: false, brightness: 50, colorTemperature: 4000 }),
      await this.add("blind", BLIND, { position: 30 }),
    ];
  }
  state = (uid: string, port: string) => this.user.object(`${uid}/main`).port(`outs.${port}` as "outs.on") as any;
  /** What was told since the last time. */
  news(): string[] {
    return this.told.splice(0).sort();
  }
}

const maker = (house: House) => house.user.object("dash/ScenesMaker", "ScenesMaker@1").calls;
async function start(): Promise<{ house: House; group: Group }> {
  const house = new House();
  const members = await house.things();
  await startScenes(house.connect("dash"));
  const { object } = await maker(house).make({ name: "Kitchen", members });
  return { house, group: house.user.object(object, "Scenes@1") as Group };
}

test("a scene is made from how things are, and brings that back", async () => {
  const { house, group } = await start();
  await group.calls.save({ scene: " Evening " });
  expect(await group.outs.scenes.get()).toEqual(["Evening"]);
  expect(house.news()).toEqual([]); // To save changes nothing.

  const [a, b, blind] = ["a", "b", "blind"].map((uid) => house.user.object(`${uid}/main`) as any);
  await Promise.all([a.ins.on.set(false), b.ins.on.set(true), blind.ins.position.set(100)]);
  await waitFor(house.state("blind", "position"), 100);
  await group.calls.save({ scene: "Morning" });
  house.news();
  await group.calls.choose({ scene: "Evening" });
  // A lamp that should be off is only told that, since its brightness could turn it on.
  expect(house.news()).toEqual(["a brightness=80", "a colorTemperature=2700", "a on=true", "b on=false", "blind position=30"]);
  expect([await group.outs.scene.get(), await group.outs.isChanged.get()]).toEqual(["Evening", false]);

  await expect(group.calls.choose({ scene: "Night" })).rejects.toThrow("no scene Night");
  await expect(group.calls.save({ scene: " " })).rejects.toThrow("name");
  await group.calls.forget({ scene: "Evening" });
  expect([await group.outs.scenes.get(), await group.outs.scene.get()]).toEqual([["Morning"], ""]);
  expect(house.warnings).toEqual([]);
});

test("the sliders change the lamps that are on, until a scene is chosen again", async () => {
  const { house, group } = await start();
  await group.calls.save({ scene: "Evening" });
  await group.ins.brightness.set(50);
  await waitFor(house.state("a", "brightness"), 40);
  await group.ins.colorTemperature.set(4000);
  await waitFor(house.state("a", "colorTemperature"), 4000);
  expect(house.news()).toEqual(["a brightness=40", "a colorTemperature=4000"]);
  expect(await group.outs.isChanged.get()).toBe(true);

  await group.ins.brightness.set(0);
  await waitFor(house.state("a", "on"), false);
  await group.ins.brightness.set(100);
  await waitFor(house.state("a", "on"), true);
  house.news();

  await group.calls.choose({ scene: "Evening" });
  // Only what is new to them is told, and the blind has never been told anything.
  expect(house.news()).toEqual(["a colorTemperature=2700", "b on=false", "blind position=30"]);
  expect([await group.ins.brightness.get(), await group.ins.colorTemperature.get(), await group.outs.isChanged.get()]).toEqual([100, null, false]);

  // What was changed is kept when it is saved.
  await group.ins.brightness.set(25);
  await waitFor(house.state("a", "brightness"), 20);
  await group.calls.save({ scene: "Evening" });
  await group.calls.choose({ scene: "Evening" });
  expect(await house.state("a", "brightness").get()).toBe(20);
  expect(await group.ins.brightness.get()).toBe(100);
  expect(house.warnings).toEqual([]);
});

test("sliders work without a scene, and what is offline is left out", async () => {
  const { house, group } = await start();
  await group.calls.save({ scene: "Evening" });
  await group.calls.forget({ scene: "Evening" });
  await group.ins.brightness.set(50);
  await waitFor(house.state("a", "brightness"), 40);

  await group.calls.save({ scene: "All" });
  house.owners.get("a")!.close();
  await waitFor(group.outs.scene, "All");
  house.news();
  await group.calls.choose({ scene: "All" });
  expect(house.news().some((text) => text.startsWith("a "))).toBe(false);
  // What it had in the scene is kept when the others are saved again.
  await group.calls.save({ scene: "All" });
  expect((await group.outs.values.get())!.All!["a/main"]).toEqual({ on: true, brightness: 40, colorTemperature: 2700 });
});

test("nothing is set after a restart, and the scenes are still there", async () => {
  const { house, group } = await start();
  await group.calls.save({ scene: "Evening" });
  await group.ins.brightness.set(50);
  await waitFor(house.state("a", "brightness"), 40);
  await Bun.sleep(10);
  const stored = house.broker.snapshot();
  const values = Object.fromEntries(stored.objects.map(({ id }) => [id, house.broker.storedValues(id) ?? {}]));
  house.broker.close();

  const next = new House(JSON.parse(JSON.stringify({ ...stored, values })));
  await next.things();
  await startScenes(next.connect("dash"));
  const again = next.user.object(group.id, "Scenes@1") as Group;
  await waitFor(again.outs.scenes, ["Evening"]);
  next.news();
  await again.ins.brightness.set(50); // As a flow does, which tells its value again.
  await again.calls.rename({ name: "Kitchen and hall" }); // Answered after it.
  expect(next.news()).toEqual([]);
  await again.calls.choose({ scene: "Evening" });
  expect(next.news()).toContain("b on=false");
  expect(next.warnings).toEqual([]);
});

test("members are decided by another object, which agents cannot use", async () => {
  const { house, group } = await start();
  const { calls, warnings } = { calls: maker(house), warnings: house.warnings };
  await group.calls.save({ scene: "Evening" });
  await expect(calls.make({ name: "No", members: ["nobody/here"] })).rejects.toThrow("cannot belong");
  await expect(calls.setMembers({ object: group.id, members: [group.id] })).rejects.toThrow("cannot belong");
  await calls.setMembers({ object: group.id, members: ["a/main"] });
  expect(Object.keys((await group.outs.values.get())!.Evening!)).toEqual(["a/main"]);
  expect((await house.user.describe("ScenesMaker@1")).tags).toContain("system");
  expect((await house.user.describe("Scenes@1")).tags).not.toContain("system");

  await calls.remove({ object: group.id });
  await expect(calls.setMembers({ object: group.id, members: [] })).rejects.toThrow("no group");
  expect(warnings).toEqual([]);
});

test("a colour gives way to a colour temperature, and comes back", async () => {
  const { user } = new House();
  const type = await user.describe("Lamp@1");
  const lamp = { ...type, ins: { ...type.ins, colorTemperature: { type: "integer" as const }, color: { type: "color" as const } } };
  const base = { lamp: { on: true, brightness: 3, color: "#ff0000" }, gone: { on: true } };
  const typeOf = (id: string) => (id === "lamp" ? lamp : undefined);
  const red = targetsOf(base, { brightness: 100, colorTemperature: null }, typeOf);
  const white = targetsOf(base, { brightness: 1, colorTemperature: 3000 }, typeOf);
  expect(white).toEqual({ lamp: { on: true, brightness: 1, colorTemperature: 3000 } }); // It does not turn off by itself.
  expect(changesIn(white, red)).toEqual({ lamp: { brightness: 3, color: "#ff0000" } });
  expect(changesIn(red, red)).toEqual({});
});

test("a dashboard is saved by the hub, and two people can change it at once", async () => {
  const house = new House();
  await offerDashboards(house.connect("dash"));
  const dashboard = await house.user.create("Dashboard@1", { name: "Kitchen" });
  const tile = (object: string) => ({ tiles: { [object]: { kind: "object", object } }, grid: { [object]: [0, 0, 3, 2] } });
  const other = house.connect("other").object(dashboard.id, "Dashboard@1");
  await Promise.all([dashboard.ins.content.patch(tile("a")), other.ins.content.patch(tile("b"))]);
  expect(Object.keys((await dashboard.ins.content.get())!.tiles!).sort()).toEqual(["a", "b"]);
  await other.calls.rename({ name: "Kitchen and hall" });
  const saved = house.broker.snapshot().objects.find(({ id }) => id === dashboard.id);
  expect(saved).toMatchObject({ name: "Kitchen and hall", persist: true });
  expect(house.warnings).toEqual([]);
});
