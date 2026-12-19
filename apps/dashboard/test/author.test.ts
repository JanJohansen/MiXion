// Dashboards that an agent makes, with the real server and a hub that checks permissions (DESIGN 14.16).

import { afterEach, expect, test } from "bun:test";
import { type Allow, House, type Rules } from "@mixion/agent";
import { Broker, EVERYTHING, type Gate, type Identity, NOTHING, type Permissions, type Session } from "@mixion/core";
import { type Asker, createHub, type Hub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { shareArranger } from "../server/arranger";
import { startDashboards } from "../server/dashboards";

const closing: { close(): void }[] = [];
afterEach(() => {
  for (const item of closing.splice(0).reverse()) item.close();
});

const ALL: Rules = { all: { access: "use" }, lock: { select: { object: "home/lock" }, access: "none" } };
const MAY: Record<string, Partial<Permissions>> = {
  pi: { share: ["*"], read: ["*"], act: ["*"] },
  developer: { read: ["*"], control: ["*"], edit: ["*"], create: ["*"] },
  editor: { read: ["*"], control: ["*"], edit: ["*"] },
  guest: { read: ["*"], control: ["*"] },
};
type Request = Parameters<Allow>[0];

async function start() {
  const permissionsOf = ({ device }: Identity) => (MAY[device] ? { ...NOTHING, ...MAY[device] } : EVERYTHING);
  const gate = { permissionsOf, isAgent: () => false, ask: () => "denied", enter: (session: Session) => session.admit({ device: session.uid }), leave: () => {} };
  const broker = new Broker({ onWarning: () => {}, gate: gate as unknown as Gate });
  closing.push(broker);
  const connect = (uid: string): Hub => {
    const hub = createHub({ broker, uid, onWarning: () => {} });
    closing.push(hub);
    return hub;
  };
  const home = connect("home");
  await home.share("Lamp@1", { key: "lamp", name: "Ceiling" });
  await home.share("Lamp@1", { key: "lock", name: "Front door" });
  const room = await home.defineType({ name: "acme.Room", version: 1, outs: { temperature: "number", humidity: "number" } });
  await home.share(room, { key: "room", name: "Kitchen air" });
  const server = connect("plugin-dashboard");
  await Promise.all([startDashboards(server), shareArranger(server)]);

  const pi = connect("pi");
  const askers: Asker[] = [];
  const desk = await pi.share(await pi.defineType({ name: "pi.Desk", version: 1, calls: { ask: {} } }), { key: "desk" });
  (desk.calls as any).ask.handle((_: unknown, { asker }: { asker: Asker }) => void askers.push(asker.keep()));
  const askerOf = async (uid: string) => {
    await (connect(uid).object("pi/desk") as any).calls.ask();
    return askers.at(-1)!;
  };

  const house = new House(pi);
  const author = house.dashboardAuthor();
  const asked: Request[] = [];
  const person = { answer: "Yes", before: async () => {} };
  const allow: Allow = async (request) => {
    asked.push(request);
    await person.before();
    if (person.answer !== "Yes") throw new Error("A person said no");
    return "Yes";
  };
  const developer = await askerOf("developer");
  const toolsFor = (asker = developer, rules = ALL) => author.tools({ rules, asker });
  const use = async (name: string, args: Record<string, unknown> = {}, asker?: Asker, rules?: Rules): Promise<any> => {
    const tool = (await toolsFor(asker, rules)).find((tool) => tool.name === `dashboard_${name}`)!;
    const result = await tool.run(args, allow);
    const json = result.slice(result.search(/[[{]/));
    return /[[{]/.test(result) ? JSON.parse(json) : result;
  };
  const user = connect("user");
  const content = (id: string) => user.object(id, "Dashboard@1").ins.content;
  return { user, use, toolsFor, askerOf, asked, person, content };
}

const KITCHEN = {
  name: "Kitchen",
  tiles: {
    light: { object: "home/lamp" },
    air: { object: "home/room", port: "humidity" },
    day: { graph: ["home/room#temperature", "home/room.outs.humidity"] },
    night: { button: "Good night" },
  },
};

test("an agent makes a dashboard after a yes, and then changes it", async () => {
  const { use, asked, content, user } = await start();
  expect(await use("read")).toBe("There are no dashboards yet.");
  const made = await use("change", KITCHEN);
  expect(asked).toEqual([
    {
      title: 'Make the dashboard "Kitchen"?',
      text: "New:\n  Ceiling\n  Kitchen air: humidity\n  A graph of Kitchen air: temperature, Kitchen air: humidity\n  Good night (a button for flows)",
      kind: "make a dashboard",
      needsSystem: false,
      isOnce: true,
    },
  ]);
  expect(made.tiles.light).toEqual({ object: "home/lamp", name: "Ceiling", at: [0, 0], size: [3, 2] });
  expect(made.tiles.day).toMatchObject({ graph: ["home/room#temperature", "home/room#humidity"], hours: 24 });
  const id = made.dashboard;
  expect((await content(id).get())!.tiles!.air).toMatchObject({ kind: "value", object: "home/room", port: "outs.humidity" });
  expect(await use("read")).toEqual([{ dashboard: id, name: "Kitchen" }]);
  // The button is a port for flows, as if a person had made it.
  for (;;) if ((await user.object(id).describe()).events.goodNight) break;

  await use("change", { dashboard: id, tiles: { air: null, light: { name: "Lamp", at: [6, 0] }, heat: { object: "home/room", port: "temperature" } } });
  expect(asked[1]).toMatchObject({ title: 'Change the dashboard "Kitchen"?', kind: `edit ${id}`, isOnce: false });
  expect(asked[1]!.text).toStartWith("New:\n  Kitchen air: temperature\n\nChanged:\n  Ceiling → Lamp (Ceiling)\n\nRemoved:\n  Kitchen air: humidity\n\n");
  const after = (await content(id).get())!;
  expect(Object.keys(after.tiles!).sort()).toEqual(["day", "heat", "light", "night"]);
  expect(after.grid!.light).toEqual([6, 0, 3, 2]);
});

test("a no changes nothing, and neither does what is wrong", async () => {
  const { use, person, asked, content, user } = await start();
  person.answer = "No";
  await expect(use("change", KITCHEN)).rejects.toThrow("said no");
  const before = asked.length;
  await expect(use("change", { name: "X", tiles: { a: { object: "home/nothing" } } })).rejects.toThrow('no object "home/nothing"');
  await expect(use("change", { name: "X", tiles: { a: { object: "home/room", port: "wind" } } })).rejects.toThrow("It has: temperature, humidity");
  await expect(use("change", { name: "X", tiles: {} })).rejects.toThrow("changes nothing");
  await expect(use("change", { name: "X", tiles: "a lamp" })).rejects.toThrow("must be an object");
  await expect(use("change", { name: "X", tiles: { a: { object: "home/lamp", at: "top" } } })).rejects.toThrow("two whole numbers");
  expect(asked.length).toBe(before);
  const all = user.discover("Dashboard@1");
  await all.ready;
  expect(all.objects).toEqual([]);

  person.answer = "Yes";
  const { dashboard } = await use("change", { name: "Hall", tiles: JSON.stringify([{ id: "light", object: "home/lamp" }]) });
  // Somebody else changes it while the person thinks.
  person.before = async () => void (await content(dashboard).patch({ tiles: { light: { name: "Mine" } } } as never));
  await expect(use("change", { dashboard, tiles: { light: null } })).rejects.toThrow("Read it again");
  person.before = async () => {};
  expect((await content(dashboard).get())!.tiles!.light!.name).toBe("Mine");
  await expect(use("change", { dashboard, tiles: { light: null } })).rejects.toThrow("dashboard_read first");
  expect((await use("read", { dashboard: "Hall" })).tiles.light.name).toBe("Mine");
  await use("change", { dashboard, tiles: { light: null } });
  await waitFor(content(dashboard), { tiles: {}, grid: {} });
});

test("an agent is told about panels, and leaves tiles in them", async () => {
  const { use, content, asked } = await start();
  const { dashboard } = await use("change", KITCHEN);
  await content(dashboard).patch({
    tiles: { more: { kind: "panel", name: "More" }, light: { panel: "more" } },
    grid: { more: [0, 8, 6, 1], light: [0, 0, 3, 2] },
  } as never);
  const read = await use("read", { dashboard });
  expect(read.note).toContain("Only people make panels");
  expect(read.tiles.more).toEqual({ panel: "More", at: [0, 8], size: [6, 1] });
  expect(read.tiles.light).toMatchObject({ object: "home/lamp", in: "more" });
  await use("change", { dashboard, tiles: { light: { name: "Lamp", size: [4, 2] } } });
  const after = (await content(dashboard).get())!;
  expect(after.tiles!.light).toMatchObject({ name: "Lamp", panel: "more" });
  expect(after.grid!.light).toEqual([0, 0, 4, 2]);
  await use("change", { dashboard, tiles: { more: null } });
  expect(asked.at(-1)!.text).toContain("Removed:\n  More (a panel)");
  const { tiles } = (await content(dashboard).get())!;
  expect(Object.keys(tiles!).sort()).toEqual(["air", "day", "light", "night"]);
  expect(tiles!.light!.panel).toBeUndefined();
});

test("who asks and the agent's rules decide", async () => {
  const { use, toolsFor, askerOf, asked, content } = await start();
  const { dashboard } = await use("change", KITCHEN);
  expect((await toolsFor()).map(({ name }) => name)).toEqual(["dashboard_read", "dashboard_change"]);
  // Somebody who can only use things, and an agent that may only read.
  expect(await toolsFor(await askerOf("guest"))).toEqual([]);
  expect(await toolsFor(undefined, { all: { access: "read" } })).toEqual([]);
  const count = asked.length;
  await expect(use("change", KITCHEN, await askerOf("editor"))).rejects.toThrow("Whoever asks you may not make dashboards");
  const LAMPS: Rules = { lamps: { select: { type: "Lamp" }, access: "use" }, pages: { select: { type: "Dashboard" }, access: "read" } };
  await use("read", { dashboard }, undefined, LAMPS);
  await expect(use("change", { dashboard, tiles: { light: null } }, undefined, LAMPS)).rejects.toThrow("may only read Kitchen");
  await expect(use("change", KITCHEN, undefined, LAMPS)).rejects.toThrow("may not make dashboards");
  expect(asked.length).toBe(count);

  // What it may not see stays, and has no name.
  await content(dashboard).patch({ tiles: { door: { kind: "object", object: "home/lock" } } } as never);
  await expect(use("change", { name: "X", tiles: { a: { object: "home/lock" } } })).rejects.toThrow('no object "home/lock"');
  const read = await use("read", { dashboard });
  expect(read.tiles.door.object).toBe("something that you may not use");
  expect(JSON.stringify(read)).not.toMatch(/home\/lock|Front door/);
  await use("change", { dashboard, tiles: { light: null } });
  expect((await content(dashboard).get())!.tiles!.door!.object).toBe("home/lock");
  // The person sees everything that is changed.
  await use("change", { dashboard, tiles: { door: null } });
  expect(asked.at(-1)!.text).toContain("Removed:\n  Front door");
});
