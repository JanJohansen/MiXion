// A flow has the permissions of whoever deployed it (DESIGN 11.5).

import { afterEach, expect, test } from "bun:test";
import { Broker, EVERYTHING, type Gate, type Identity, NOTHING, type Permissions, type Session, type StoredState } from "@mixion/core";
import { cleanUp, type Flow, Setup, until } from "./helpers";

afterEach(cleanUp);

const DEVELOPER: Partial<Permissions> = { read: ["*"], control: ["*"], edit: ["*"], create: ["*"] };
/** May make flows, but only with lamps. */
const GUEST: Partial<Permissions> = { read: ["*"], control: ["Lamp", "Flow"], edit: ["Flow"], create: ["Flow", "logic.*"] };

const FLOW = (lamp: string, lock = "") => ({
  nodes: {
    sensor: { object: "hall/sensor" },
    not: { create: "logic.Not@1" },
    lamp: { object: lamp },
    ...(lock && { lock: { object: lock, name: "The lock" } }),
  },
  links: {
    l1: { from: "sensor.on", to: "not.input" },
    l2: { from: "not.output", to: "lamp.on" },
    ...(lock && { l3: { from: "not.output", to: "lock.on" } }),
  },
});

/** A hub where the test decides what each client may do. */
class Guarded extends Setup {
  readonly may: Record<string, Partial<Permissions>> = { user: DEVELOPER, guest: GUEST };

  static async begin(): Promise<Guarded> {
    const setup = new Guarded();
    setup.replace();
    await setup.startServer();
    return setup;
  }

  replace(stored?: StoredState): void {
    const gate = {
      permissionsOf: ({ client }: Identity) => (this.may[client] ? { ...NOTHING, ...this.may[client] } : EVERYTHING),
      ask: () => "denied",
      enter: (session: Session) => session.admit({ client: session.uid }),
      leave: () => {},
    } as unknown as Gate;
    this.broker.close();
    this.broker = new Broker({ gate, onWarning: (text) => this.warnings.push(text), removeAfterMs: 30, ...(stored && { stored }) });
    this.user = this.connect("user");
  }

  permit(who: string, given: Partial<Permissions>): void {
    this.may[who] = given;
    this.broker.permissionsChanged(who);
  }

  /** `change` is what is different in what the hub has saved. */
  async restart(change: (stored: StoredState) => void): Promise<void> {
    this.stopServer();
    const stored = this.broker.snapshot();
    const values = Object.fromEntries(stored.objects.map(({ id }) => [id, this.broker.storedValues(id) ?? {}]));
    const copy = JSON.parse(JSON.stringify({ ...stored, values })) as StoredState;
    change(copy);
    this.replace(copy);
    await this.startServer();
  }

  async switch(uid: string) {
    const object = await this.connect(uid).share("Switchable@1", { key: "lock" });
    const told: (boolean | null)[] = [];
    object.ins.on.onChange((on) => void told.push(on));
    return { id: object.id, told };
  }
}

const statusIs = (flow: Flow, status: string) => until(async () => (await flow.outs.status.get()) === status, `the status ${status}`);

test("deploying needs the permission for everything that the flow does", async () => {
  const setup = await Guarded.begin();
  const { sensor } = await setup.sensor("hall", true);
  const [lamp, lock] = [await setup.lamp("ceiling"), await setup.switch("door")];
  const guest = setup.connect("guest");
  const flow = (await guest.create("Flow@1", { key: "a", ins: { draft: FLOW(lamp.id) } })) as Flow;
  await flow.calls.deploy();
  await statusIs(flow, "running");
  await until(() => lamp.told.at(-1) === false);
  expect(setup.broker.mandates()).toMatchObject([{ object: "flow/a", by: { client: "guest" } }]);

  // The flow that runs goes on as before.
  await flow.ins.draft.set(FLOW(lamp.id, lock.id));
  const error = await flow.calls.deploy().catch((error) => error);
  expect(error.code).toBe("denied");
  expect(error.message).toContain("links.l3: Whoever deploys it needs the permission to control lock");
  sensor.outs.on.set(false);
  await until(() => lamp.told.at(-1) === true);
  expect(lock.told).toEqual([]);

  // Somebody who may do it takes over, and then the guest can start and stop it.
  await setup.user.object(flow.id, "Flow@1").calls.deploy();
  await until(() => lock.told.at(-1) === true);
  expect(setup.broker.mandates()).toMatchObject([{ by: { client: "user" } }]);
  const links = setup.broker.snapshot().links;
  expect(links.map(({ createdBy, through, mandate }) => [createdBy.client, through?.client, mandate])).toEqual(
    Array(3).fill(["user", "flow", "flow/a"]),
  );
  await flow.calls.stop();
  expect(setup.broker.snapshot().links).toEqual([]);
  await flow.calls.start();
  await statusIs(flow, "running");

  // A node that they may not make.
  await flow.ins.draft.set({ nodes: { wait: { create: "time.Delay@1" } }, links: {} });
  await expect(flow.calls.deploy()).rejects.toThrow("create time.Delay@1");
  expect(setup.warnings).toEqual([]);
});

test("a flow loses what its deployer loses, also after a restart, and an ended mandate gives nothing", async () => {
  const setup = await Guarded.begin();
  const begin = async () => ({ ...(await setup.sensor("hall", false)), lamp: await setup.lamp("ceiling") });
  let { sensor, lamp } = await begin();
  const flow = async () => setup.user.object("flow/a", "Flow@1") as Flow;
  await setup.newFlow("a", FLOW(lamp.id));
  await (await flow()).calls.deploy();
  await until(() => lamp.told.at(-1) === true);

  setup.permit("user", { ...DEVELOPER, control: ["Flow"] });
  await statusIs(await flow(), "problem");
  expect(await (await flow()).outs.problems.get()).toEqual({ "links.l2": "user, who made it, no longer has permission. It works again when somebody who may do it deploys the flow" });
  sensor.outs.on.set(true);
  await Bun.sleep(50);
  expect(lamp.told).toEqual([true]);
  setup.permit("user", DEVELOPER);
  await statusIs(await flow(), "running");
  await until(() => lamp.told.at(-1) === false);

  await setup.restart(() => {});
  ({ sensor, lamp } = await begin());
  await until(() => lamp.told.at(-1) === true);
  expect(setup.broker.snapshot().links.every(({ createdBy, mandate }) => createdBy.client === "user" && mandate === "flow/a")).toBeTrue();

  setup.broker.endMandate({ client: "admin" }, "flow/a");
  await statusIs(await flow(), "problem");
  // Not even after a restart does it get the permissions of the flow server instead.
  await setup.restart(() => {});
  ({ sensor, lamp } = await begin());
  await statusIs(await flow(), "problem");
  await Bun.sleep(50);
  expect(lamp.told).toEqual([]);
  await (await flow()).calls.deploy();
  await until(() => lamp.told.at(-1) === true);

  await (await flow()).remove();
  await until(() => setup.broker.mandates().length === 0);
  expect(setup.warnings).toEqual([]);
});

test("a flow from before there were mandates goes on until it is deployed again", async () => {
  const setup = await Guarded.begin();
  await setup.sensor("hall", false);
  await setup.lamp("ceiling");
  await (await setup.newFlow("a", FLOW("ceiling/lamp"))).calls.deploy();
  await setup.restart((stored) => {
    stored.mandates = [];
    delete (stored.values!["flow/a"] as Record<string, unknown>)["outs.hasMandate"];
    for (const link of stored.links) {
      Object.assign(link, { createdBy: { client: "flow" } });
      delete link.through;
      delete link.mandate;
    }
  });
  await setup.sensor("hall", false);
  const lamp = await setup.lamp("ceiling");
  await until(() => lamp.told.at(-1) === true);
  const flow = setup.user.object("flow/a", "Flow@1") as Flow;
  await statusIs(flow, "running");
  expect(await flow.outs.hasMandate.get()).toBe(false);

  await flow.calls.deploy();
  expect(await flow.outs.hasMandate.get()).toBe(true);
  await statusIs(flow, "running");
  expect(setup.broker.snapshot().links.map(({ mandate }) => mandate)).toEqual(["flow/a", "flow/a"]);
  expect(setup.warnings).toEqual([]);
});

test("a link that two flows want has the permissions of one that still wants it", async () => {
  const setup = await Guarded.begin();
  await setup.sensor("hall", false);
  const lamp = await setup.lamp("ceiling");
  const direct = { nodes: { sensor: { object: "hall/sensor" }, lamp: { object: lamp.id } }, links: { l1: { from: "sensor.on", to: "lamp.on" } } };
  const first = await setup.newFlow("a", direct);
  const second = await setup.newFlow("b", direct);
  await first.calls.deploy();
  await setup.connect("guest").object("flow/b", "Flow@1").calls.deploy();
  const behind = () => setup.broker.snapshot().links.map(({ createdBy, mandate }) => [createdBy.client, mandate]);
  expect(behind()).toEqual([["user", "flow/a"]]);
  // The other one may still do it.
  setup.permit("user", { ...DEVELOPER, control: ["Flow"] });
  await until(() => behind()[0]?.[0] === "guest");
  await statusIs(second, "running");
  setup.permit("user", DEVELOPER);
  await second.calls.stop();
  expect(behind()).toEqual([["user", "flow/a"]]);
  expect(setup.warnings).toEqual([]);
});
