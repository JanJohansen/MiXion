import { afterEach, expect, test } from "bun:test";
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { cleanUp, type Flow, Setup, until } from "./helpers";

afterEach(cleanUp);

type Functions = RemoteObject<DefinitionOf<"Functions@1">>;

const SUM = {
  name: "Sum",
  ins: { a: "number", b: { type: "number", default: 1 } },
  outs: { output: "number" },
  code: "const sum: number = ins.a + ins.b;\nreturn { output: sum };",
};

async function start() {
  const setup = await Setup.start();
  const functions = setup.user.object("flow/Functions", "Functions@1") as Functions;
  const save = async (changes: object = {}) => (await functions.calls.save({ ...SUM, ...changes })).type;
  /** Finds what the flow has created, as another program would. */
  const output = (id: string) => setup.user.object(id).port("outs.output") as any;
  return { setup, functions, save, output };
}
const problemsOf = async (flow: Flow) => (await flow.outs.problems.get()) as Record<string, string>;

test("a function block can be used in a flow, and is there after a restart", async () => {
  const { setup, functions, save, output } = await start();
  expect(await save()).toBe("function.Sum@1");
  expect(await save()).toBe("function.Sum@1"); // nothing has changed
  const flow = await setup.newFlow("math", {
    nodes: { sum: { create: "function.Sum@1", ins: { a: 2 } }, not: { create: "logic.Not@1" } },
    links: {},
  });
  await flow.calls.deploy();
  await waitFor(output("flow/math.sum"), 3);

  setup.stopServer();
  await setup.startServer();
  await waitFor(output("flow/math.sum"), 3);
  await waitFor(functions.outs.functions as any, {
    Sum: { type: "function.Sum@1", ins: SUM.ins, outs: SUM.outs, code: SUM.code, old: {} },
  });
  expect(setup.warnings).toEqual([]);
});

test("a change is a new version, and flows keep the one that they have", async () => {
  const { setup, functions, save, output } = await start();
  const oldVersions = async () => Object.keys((await functions.outs.functions.get())!.Sum!.old ?? {});
  await save();
  const draft = { nodes: { sum: { create: "function.Sum@1", ins: { a: 2, b: 5 } } }, links: {}, layout: {} };
  const flow = await setup.newFlow("math", draft);
  await flow.calls.deploy();
  await waitFor(output("flow/math.sum"), 7);

  expect(await save({ ins: { a: "number", b: "boolean" }, code: "return { output: ins.a * 10 }" })).toBe("function.Sum@2");
  expect(await flow.ins.draft.get()).toEqual(draft);
  expect(await output("flow/math.sum").get()).toBe(7);
  await flow.calls.deploy(); // also with the old version
  await flow.ins.draft.set({ nodes: { sum: { create: "function.Sum@2", ins: { a: 2 } } }, links: {}, layout: {} });
  expect(await output("flow/math.sum").get()).toBe(7);

  // Both versions are there after a restart.
  setup.stopServer();
  await setup.startServer();
  await waitFor(output("flow/math.sum"), 7);
  await flow.calls.deploy();
  await waitFor(output("flow/math.sum"), 20);

  // Now nobody uses the first one.
  expect(await oldVersions()).toEqual(["1"]);
  setup.stopServer();
  await setup.startServer();
  expect(await oldVersions()).toEqual([]);
  await waitFor(output("flow/math.sum"), 20);
});

test("code that cannot be used is refused, and tells where the mistake is", async () => {
  const { save, functions } = await start();
  await expect(save({ code: "const a = 1;\nreturn { output: " })).rejects.toThrow(/line \d: /);
  await expect(save({ code: "return { output: await 1 }" })).rejects.toThrow("line 1: ");
  await expect(save({ name: "sum" })).rejects.toThrow("must start with A-Z");
  await expect(save({ outs: {} })).rejects.toThrow("at least one out");
  await expect(save({ ins: { a: "nmber" } })).rejects.toThrow("nmber");
  await Bun.sleep(20);
  expect(await (functions.outs.functions as any).get()).toEqual({});
  await save();
  await expect(save({ name: "SUM" })).rejects.toThrow("too close to Sum");
  const script = { ...SUM, name: "Sum", events: {}, calls: {} };
  await expect(functions.calls.saveScript(script)).rejects.toThrow("too close to Sum");
});

test("code that fails is a problem in its flow, until it works again", async () => {
  const { setup, save, output } = await start();
  await save({ code: 'if (ins.a < 0) throw new Error("too low"); return ins.a > 9 ? { output: "x" } : { output: ins.a }' });
  const flow = await setup.newFlow("math", {
    nodes: { sum: { create: "function.Sum@1", ins: { a: -1 } }, fine: { create: "function.Sum@1", ins: { a: 1 } } },
    links: {},
  });
  await flow.calls.deploy();
  expect(await problemsOf(flow)).toEqual({ "nodes.sum": "The code failed: too low" });
  expect(await flow.outs.status.get()).toBe("problem");
  await waitFor(output("flow/math.sum"), null);
  await waitFor(output("flow/math.fine"), 1);

  const set = (a: number) => setup.user.object("flow/math.sum").port("ins.a").set(a);
  await set(10);
  await until(async () => (await problemsOf(flow))["nodes.sum"]?.includes("output must be a number"), "another problem");
  await set(3);
  await until(async () => Object.keys(await problemsOf(flow)).length === 0, "no problems");
  await waitFor(output("flow/math.sum"), 3);
  expect(await flow.outs.status.get()).toBe("running");
});

test("code cannot change the values of others, and waits for the ins that it reads", async () => {
  const { setup, save, output } = await start();
  const list = { type: "list", items: "number" };
  await save({ ins: { a: list, b: "number" }, outs: { output: list }, code: "ins.a.sort(); return { output: ins.a }" });
  await (await setup.newFlow("list", { nodes: { sort: { create: "function.Sum@1" } }, links: {} })).calls.deploy();
  await waitFor(output("flow/list.sort"), null);
  const node = setup.user.object("flow/list.sort");
  await node.port("ins.a").set([3, 1, 2]);
  await waitFor(output("flow/list.sort"), [1, 2, 3]);
  expect(await (node.port("ins.a") as any).get()).toEqual([3, 1, 2]);
});

test("a function can be removed when no flow uses it, and its name used again", async () => {
  const { setup, functions, save } = await start();
  await save();
  const flow = await setup.newFlow("math", { nodes: { sum: { create: "function.Sum@1" } }, links: {} });
  await expect(functions.calls.remove({ name: "Sum" })).rejects.toThrow("It is used in: Flow");
  await flow.remove();
  await functions.calls.remove({ name: "Sum" });
  expect(await (functions.outs.functions as any).get()).toEqual({});
  await expect(setup.user.create("function.Sum@1")).rejects.toThrow();
  // The hub still knows the type of the first one.
  expect(await save({ ins: { a: "string" }, code: "return { output: ins.a.length }" })).toBe("function.Sum@2");
});

test("a function has an icon, which a new version keeps unless it gets another", async () => {
  const { setup, functions, save } = await start();
  const iconOf = async (type: string) => (await setup.user.describe(type)).icon;
  expect(await iconOf(await save())).toBe("function");
  expect(await iconOf(await save({ icon: "plus" }))).toBe("plus");
  expect(await save()).toBe("function.Sum@2"); // without one, nothing has changed
  expect(await iconOf(await save({ code: "return { output: 0 }" }))).toBe("plus");
  await expect(save({ icon: "https://example.com/a.svg" })).rejects.toThrow("icon");
  expect((await functions.outs.functions.get())!.Sum).toMatchObject({ type: "function.Sum@3", icon: "plus" });

  setup.stopServer();
  await setup.startServer();
  expect(await iconOf("function.Sum@3")).toBe("plus");
  expect(setup.warnings).toEqual([]);
});
