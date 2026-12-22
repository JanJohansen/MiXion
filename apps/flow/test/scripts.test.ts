// Script nodes: code that says what a node does (DESIGN 11.4).

import { afterEach, expect, test } from "bun:test";
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import type { FlowContent } from "../shared/flow";
import { cleanUp, type Flow, Setup, until } from "./helpers";

afterEach(cleanUp);

type Functions = RemoteObject<DefinitionOf<"Functions@1">>;

/** Switches off some time after the last movement, and counts with a timer. */
const LIGHT = {
  name: "Light",
  ins: { motion: "boolean", ms: { type: "number", default: 20 } },
  outs: { on: "boolean", ticks: "number" },
  events: { off: { data: { after: "number" } } },
  calls: { reset: {} },
  code: `
    let count: number = 0;
    let off;
    outs.ticks.set(0);
    setInterval(() => outs.ticks.set(++count), 5);
    ins.motion.onChange((motion) => {
      clearTimeout(off);
      if (motion) return outs.on.set(true);
      off = setTimeout(() => {
        outs.on.set(false);
        events.off.emit({ after: ins.ms.value });
      }, ins.ms.value);
    });
    calls.reset.handle(() => outs.ticks.set((count = 0)));
    onStop(() => { globalThis.stopped = (globalThis.stopped ?? 0) + 1; });`,
};
const stopped = () => (globalThis as any).stopped ?? 0;

async function start() {
  const setup = await Setup.start();
  const functions = setup.user.object("flow/Functions", "Functions@1") as Functions;
  const save = async (changes: object = {}) => (await functions.calls.saveScript({ ...LIGHT, ...changes })).type;
  const node = (id = "flow/hall.light") => setup.user.object(id) as any;
  return { setup, save, node };
}
const flowWith = (create: string, ins = {}): FlowContent => ({ nodes: { light: { create, ins } }, links: {} });
const problemsOf = async (flow: Flow) => (await flow.outs.errors.get()) as Record<string, string>;

test("a script remembers, waits, and stops completely together with its node", async () => {
  const { setup, save, node } = await start();
  const type = await save();
  expect(type).toBe("script.Light@1");
  const flow = await setup.newFlow("hall", flowWith(type));
  await flow.calls.deploy();
  const light = node();
  const off: unknown[] = [];
  light.port("events.off").subscribe((data: unknown) => off.push(data));
  await light.port("ins.motion").set(true);
  await waitFor(light.port("outs.on"), true);
  await light.port("ins.motion").set(false);
  await waitFor(light.port("outs.on"), false);
  await until(() => off.length === 1);
  expect(off).toEqual([{ after: 20 }]);
  await until(async () => (await light.port("outs.ticks").get()) > 8, "it ticks");
  await light.port("calls.reset")();
  expect(await light.port("outs.ticks").get()).toBeLessThan(8);

  const before = stopped();
  await flow.ins.draft.patch({ nodes: { light: null } });
  await flow.calls.deploy();
  expect(stopped()).toBe(before + 1);
  // A timer that went on would fail, since its output is gone.
  await Bun.sleep(30);
  expect(await problemsOf(flow)).toEqual({});
  expect(setup.warnings).toEqual([]);
});

test("a script is there after a restart, with the versions that flows have", async () => {
  const { setup, save, node } = await start();
  const flow = await setup.newFlow("hall", flowWith(await save()));
  await flow.calls.deploy();
  // Another flow has a copy of the node, and only one of them is changed.
  const other = await setup.newFlow("cellar", flowWith("script.Light@1"));
  await other.calls.deploy();
  expect(await save({ code: "outs.ticks.set(-1)" })).toBe("script.Light@2");
  expect((await other.ins.draft.get())!.nodes!.light!.create).toBe("script.Light@1");
  await flow.ins.draft.set(flowWith("script.Light@2"));
  await flow.calls.deploy();
  await waitFor(node().port("outs.ticks"), -1);
  await until(async () => (await node("flow/cellar.light").port("outs.ticks").get()) > 0, "the copy ticks");

  await setup.restartAll();
  const again = setup.user.object("flow/hall.light").port("outs.ticks") as any;
  await waitFor(again, -1);
  const saved = setup.user.object("flow/Functions").port("outs.scripts") as any;
  const entry = (await saved.get()).Light;
  expect([entry.type, Object.keys(entry.old), entry.old[1].code]).toEqual(["script.Light@2", ["1"], LIGHT.code]);

  const functions = setup.user.object("flow/Functions", "Functions@1") as Functions;
  await expect(functions.calls.remove({ name: "Light" })).rejects.toThrow("It is used in");
  await setup.user.object("flow/cellar").remove();
  expect(Object.keys((await saved.get()).Light.old)).toEqual(["1"]); // until the next restart
  await setup.restartAll();
  const left = async () => (await (setup.user.object("flow/Functions").port("outs.scripts") as any).get()) as any;
  expect((await left()).Light.old).toEqual({});
  await setup.user.object("flow/hall").remove();
  await setup.restartAll();
  expect(Object.keys(await left())).toEqual(["Light"]); // It can be used again.
  await (setup.user.object("flow/Functions", "Functions@1") as Functions).calls.remove({ name: "Light" });
  expect(await left()).toEqual({});
});

test("what goes wrong in a script is a problem of its node", async () => {
  const { setup, save, node } = await start();
  await expect(save({ code: "const x = ;" })).rejects.toThrow("line 1: ");
  await expect(save({ name: "light" })).rejects.toThrow("must start with A-Z");
  const type = await save({
    code: `
      ins.motion.onChange((motion) => {
        if (motion) throw new Error("too bright");
        outs.ticks.set(1);
      });
      calls.reset.handle(async () => {
        await Bun.sleep(1);
        outs.ticks.set("no");
      });`,
  });
  const flow = await setup.newFlow("hall", flowWith(type));
  await flow.calls.deploy();
  expect(await problemsOf(flow)).toEqual({});
  await node().port("ins.motion").set(true);
  const text = "The code failed: too bright";
  await until(async () => (await problemsOf(flow))["nodes.light"] === text, "the problem");
  await expect(node().port("calls.reset")()).rejects.toThrow("ticks");
  await node().port("ins.motion").set(false);
  await until(async () => (await problemsOf(flow))["nodes.light"]?.includes("ticks"), "the other problem");

  // Code that fails at once, also after it has waited.
  const second = await save({ code: "await 1; nothing.here();" });
  await flow.ins.draft.set(flowWith(second));
  await flow.calls.deploy();
  await until(async () => (await problemsOf(flow))["nodes.light"]?.includes("nothing"), "the last problem");
  expect(setup.warnings).toEqual([]);
});

test.each([
  ["ins.ms < 5", "ins.ms"],
  ["ins.ms * 1000", "ins.ms"],
  ["`${ins.motion}`", "ins.motion"],
  ["outs.ticks + 1", "outs.ticks"],
])("%s in a script is an error that tells about value", async (code, port) => {
  const { setup, save } = await start();
  const flow = await setup.newFlow("hall", flowWith(await save({ code })));
  await flow.calls.deploy();
  const text = `The code failed: ${port} is a port and not its value. Write ${port}.value`;
  await until(async () => (await problemsOf(flow))["nodes.light"] === text, "the problem");
});

test("a loop that waits ends when the node has gone", async () => {
  const { setup, save, node } = await start();
  const type = await save({
    code: "for (let i = 0; ; i++) { globalThis.rounds = i; outs.ticks.set(i); await Bun.sleep(1); }",
  });
  const flow = await setup.newFlow("hall", flowWith(type));
  await flow.calls.deploy();
  await until(async () => (await node().port("outs.ticks").get()) > 3, "it runs");
  await flow.calls.stop();
  await Bun.sleep(10);
  const { rounds } = globalThis as any;
  await Bun.sleep(20);
  expect((globalThis as any).rounds).toBe(rounds);
});

/** Asks others through its call output, and answers whoever calls it. */
const TELL = {
  name: "Tell",
  ins: { place: { type: "string", default: "Hall" } },
  outs: {},
  calls: { tell: { args: { text: "string" }, result: { text: "string" }, seconds: 60 } },
  callers: { ask: { args: { text: "string" }, result: { text: "string" } } },
  code: `
    calls.tell.handle(async ({ text }) => {
      const { text: answer } = await callers.ask({ text: text.toUpperCase() });
      return { text: ins.place.value + ": " + answer };
    });`,
};

test("a script gets results through its call outputs, and returns results", async () => {
  const { setup, save, node } = await start();
  const type = await save(TELL);
  expect((await setup.user.describe(type)).calls.tell!.seconds).toBe(60);
  const echo = await save({ ...TELL, name: "Echo", callers: {}, code: `calls.tell.handle(({ text }) => ({ text: text + "!" }));` });
  const links = { l1: { from: "a.ask", to: "b.tell" } };
  const nodes = { a: { create: type }, b: { create: echo }, c: { create: echo, ins: { place: "Cellar" } } };
  const flow = await setup.newFlow("hall", { nodes, links });
  await flow.calls.deploy();
  const tell = (text: string) => node("flow/hall.a").port("calls.tell")({ text });
  expect(await tell("hi")).toEqual({ text: "Hall: HI!" });

  // Another link takes its place.
  await flow.ins.draft.set({ nodes, links: { l2: { from: "a.ask", to: "c.tell" } } });
  await flow.calls.deploy();
  expect(await tell("you")).toEqual({ text: "Hall: YOU!" });
  expect(await problemsOf(flow)).toEqual({});

  // Without a link, it fails, and the node tells why.
  await flow.ins.draft.set({ nodes, links: {} });
  await flow.calls.deploy();
  await expect(tell("nobody")).rejects.toThrow();
  await until(async () => (await problemsOf(flow))["nodes.a"], "the problem");
  expect(setup.warnings).toEqual([]);
});

test("a script that was saved before there were call outputs is still the same version", async () => {
  const { setup, save } = await start();
  await save();
  await save({ code: "" });
  await setup.restartAll((values) => {
    const { Light } = values["flow/Functions"]!["outs.scripts"];
    expect(Light.callers).toEqual({});
    delete Light.callers;
    delete Light.old[1].callers;
  });
  const functions = setup.user.object("flow/Functions", "Functions@1") as Functions;
  expect((await functions.calls.saveScript({ ...LIGHT, code: "" })).type).toBe("script.Light@2");
  expect(setup.warnings).toEqual([]);
});
