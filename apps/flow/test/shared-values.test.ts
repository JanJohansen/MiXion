// Values that all flows can use (DESIGN 11.9).

import { afterEach, expect, test } from "bun:test";
import { waitFor } from "@mixion/sdk/testing";
import { checkFlow } from "../shared/flow";
import { cleanUp, Setup, until } from "./helpers";

afterEach(cleanUp);

const make = (setup: Setup, wanted: Record<string, unknown>) =>
  setup.user.object("flow/SharedValues", "SharedValues@1").calls.make(wanted as any);
const shared = (setup: Setup, key: string) => setup.user.object(`flow/${key}`) as any;
const linked = (sensor: string, value: string) => ({
  nodes: { sensor: { object: sensor }, home: { object: value } },
  links: { l1: { from: "sensor.on", to: "home.value" } },
});

test("the latest change counts, also when several flows set the same value", async () => {
  const setup = await Setup.start();
  const { object } = await make(setup, { name: "Somebody is home", kind: "boolean" });
  expect(object).toBe("flow/SomebodyIsHome");
  const value = shared(setup, "SomebodyIsHome").port("outs.value");
  await waitFor(value, false);

  const [a, b] = [await setup.sensor("a", false), await setup.sensor("b", false)];
  for (const [key, { id }] of [["one", a], ["two", b]] as const) {
    const flow = await setup.newFlow(key, linked(id, object));
    await flow.calls.deploy();
    await waitFor(flow.outs.status, "running");
  }
  a.sensor.outs.on.set(true);
  await waitFor(value, true);
  b.sensor.outs.on.set(true);
  b.sensor.outs.on.set(false);
  await waitFor(value, false);
  a.sensor.outs.on.set(false);
  a.sensor.outs.on.set(true);
  await waitFor(value, true);

  // By hand, with an event and with a button.
  const { ins, calls } = shared(setup, "SomebodyIsHome");
  await calls.set({ value: false });
  await waitFor(value, false);
  await until(async () => (await ins.value.get()) === false);
  await ins.value.set(true);
  await waitFor(value, true);
  await calls.toggle();
  await waitFor(value, false);
  expect(setup.warnings).toEqual([]);
});

test("a restart is not a change, and the value is kept", async () => {
  const setup = await Setup.start();
  const { object } = await make(setup, { name: "Home", kind: "boolean", description: "Somebody is here" });
  const sensor = await setup.sensor("a", true);
  const flow = await setup.newFlow("one", linked(sensor.id, object));
  await flow.calls.deploy();
  await waitFor(shared(setup, "Home").port("outs.value"), true);
  await shared(setup, "Home").calls.set({ value: false });
  await waitFor(shared(setup, "Home").port("outs.value"), false);
  await Bun.sleep(10);

  await setup.restartAll();
  const again = await setup.sensor("a", true);
  await waitFor(setup.user.object("flow/one", "Flow@1").outs.status, "running");
  await Bun.sleep(30);
  expect(await shared(setup, "Home").outs.value.get()).toBe(false);
  again.sensor.outs.on.set(false);
  again.sensor.outs.on.set(true);
  await waitFor(shared(setup, "Home").port("outs.value"), true);
  expect((await setup.user.describe("shared.Home@1")).description).toBe("Somebody is here");
});

test("each kind of value has a type of its own", async () => {
  const setup = await Setup.start();
  await make(setup, { name: "Mode", kind: "choice", options: ["Home", "Away", "Night"] });
  await waitFor(shared(setup, "Mode").port("outs.value"), "Home");
  await shared(setup, "Mode").ins.value.set("Night");
  await waitFor(shared(setup, "Mode").port("outs.value"), "Night");
  expect(shared(setup, "Mode").ins.value.set("Party")).rejects.toThrow();

  await make(setup, { name: "Ønsket varme 2", kind: "number", unit: "°C", range: [5, 30] });
  const { outs } = await setup.user.describe("shared.OensketVarme2@1");
  expect(outs.value).toMatchObject({ type: "number", unit: "°C", min: 5, max: 30 });

  const refused: [Record<string, unknown>, RegExp][] = [
    [{ name: "mode", kind: "boolean" }, /already/],
    [{ name: "Functions", kind: "boolean" }, /already/],
    [{ name: "!", kind: "boolean" }, /letter/],
    [{ name: "X", kind: "choice", options: ["one", "one"] }, /two options/],
    [{ name: "X", kind: "number", range: [3, 1] }, /lowest/],
  ];
  for (const [wanted, problem] of refused) await expect(make(setup, wanted)).rejects.toThrow(problem);
});

test("a removed value is gone after a restart, and its name can be used for another kind", async () => {
  const setup = await Setup.start();
  await make(setup, { name: "Guests", kind: "boolean" });
  await shared(setup, "Guests").calls.rename({ name: "Visitors" });
  await setup.user.object("flow/Guests").remove();
  await setup.restartAll();
  await Bun.sleep(10);
  expect(setup.broker.snapshot().objects.map(({ id }) => id)).not.toContain("flow/Guests");
  await make(setup, { name: "Guests", kind: "number" });
  await shared(setup, "Guests").ins.value.set(3);
  await waitFor(shared(setup, "Guests").port("outs.value"), 3);
  expect(setup.warnings).toEqual([]);
});

test("a loop through a shared value is found, also when it is on the canvas twice", async () => {
  const setup = await Setup.start();
  const { object } = await make(setup, { name: "Home", kind: "boolean" });
  const types = new Map([
    ["shared.Home@1", await setup.user.describe("shared.Home@1")],
    ["logic.Not@1", await setup.user.describe("logic.Not@1")],
  ]);
  const around = {
    type: (id: string) => types.get(id), typeOfObject: () => "shared.Home@1", isOffered: () => true, isA: (a: string, b: string) => a === b,
  };
  const links = { l1: { from: "a.value", to: "not.input" }, l2: { from: "not.output", to: "b.value" } };
  const nodes = { a: { object }, b: { object }, not: { create: "logic.Not@1" } };
  expect(JSON.stringify(checkFlow({ nodes, links }, around))).toMatch(/loop|circle/i);
  expect(checkFlow({ nodes: { ...nodes, b: { object: "other/value" } }, links }, around)).toEqual({});
});
