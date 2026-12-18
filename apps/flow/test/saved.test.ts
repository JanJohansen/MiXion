// Flows are saved by the hub, and were files before.

import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { waitFor } from "@mixion/sdk/testing";
import { cleanUp, Setup, until } from "./helpers";

afterEach(cleanUp);

const DOUBLE = { ins: { a: "number" }, outs: { output: "number" }, code: "return { output: ins.a * 2 }" };
const CONTENT = {
  nodes: { double: { create: "function.Double@1", ins: { a: 4 } }, not: { create: "logic.Not@1" } },
  links: {},
  layout: { double: [10, 20] },
};

test("flows and functions are there when both the hub and the flow server have restarted", async () => {
  const setup = await Setup.start();
  await setup.user.object("flow/Functions", "Functions@1").calls.save({ name: "Double", ...DOUBLE });
  const options = { key: "a", name: "First", ins: { draft: CONTENT } };
  const flow = await setup.user.create("Flow@1", options);
  await flow.calls.deploy();
  await flow.ins.draft.patch({ layout: { double: [30, 40] } });
  const stopped = await setup.user.create("Flow@1", { key: "b", ins: { draft: CONTENT, autostart: false } });
  await stopped.calls.deploy();
  await Bun.sleep(10);

  await setup.restartAll();
  const again = setup.user.object("flow/a", "Flow@1");
  await waitFor(again.outs.status, "running");
  expect(await again.ins.draft.get()).toEqual({ ...CONTENT, layout: { double: [30, 40] } });
  expect(await again.outs.active.get()).toEqual(CONTENT);
  expect(await again.outs.deployedBy.get()).toEqual({ device: "user" } as any);
  await waitFor(setup.user.object("flow/a.double").port("outs.output"), 8);
  await waitFor(setup.user.object("flow/b", "Flow@1").outs.status, "stopped");
  expect(readdirSync(setup.folder)).toEqual([]);
  expect(setup.warnings).toEqual([]);

  // Nodes belong to the running flow, and are not saved themselves.
  const saved = setup.broker.snapshot().objects.map(({ id }) => id);
  expect(saved.sort()).toEqual(["flow/Functions", "flow/a", "flow/b"]);

  await again.remove();
  await setup.restartAll();
  await waitFor(setup.user.object("flow/b", "Flow@1").outs.status, "stopped");
  const found = setup.user.discover("Flow@1");
  await found.ready;
  expect(found.objects.map(({ id }) => id)).toEqual(["flow/b"]);
});

test("a node that the hub saves, such as a conversation, is kept until it is removed", async () => {
  const setup = await Setup.start();
  let made = 0;
  const startNotes = async () => {
    const hub = setup.connect("notes");
    const type = await hub.defineType({
      name: "notes.Note", version: 1,
      ins: { color: { type: "string", default: "" } },
      outs: { text: { type: "string", default: "" } },
      calls: { write: { args: { text: "string" } } },
    });
    await hub.offer(type, { persist: true }, ({ outs, calls }: any) => {
      made++;
      outs.text.set(outs.text.value);
      calls.write.handle(({ text }: { text: string }) => outs.text.set(text));
    });
    return hub;
  };
  let notes = await startNotes();
  const content = (color: string) => ({
    nodes: { note: { create: "notes.Note@1", ins: { color } }, text: { create: "logic.Convert@1" } },
    links: { l1: { from: "note.text", to: "text.input" } },
  });
  const flow = await setup.newFlow("hall", content("red"));
  await flow.calls.deploy();
  const note = () => setup.user.object("notes/hall.note") as any;
  const shown = () => setup.user.object("flow/hall.text").port("outs.text");
  await note().calls.write({ text: "milk" });
  await waitFor(shown(), "milk");

  // The flow server restarts, and then the plugin with the notes.
  setup.stopServer();
  await setup.startServer();
  await waitFor(shown(), "milk");
  await flow.ins.draft.set(content("blue"));
  await flow.calls.deploy();
  await waitFor(note().ins.color, "blue");
  notes.close();
  await until(async () => (await flow.outs.problems.get())?.["nodes.note"] === "It is offline");
  notes = await startNotes();
  await waitFor(flow.outs.status, "running");
  await note().calls.write({ text: "bread" });
  await waitFor(shown(), "bread");
  expect(made).toBe(2);

  // Everything restarts, and the plugin is the last.
  notes.close();
  await setup.restartAll();
  const again = setup.user.object("flow/hall", "Flow@1");
  await waitFor(again.outs.status, "problem");
  await startNotes();
  await waitFor(again.outs.status, "running");
  await waitFor(shown(), "bread");

  // A flow that has been stopped can go on, also after a restart.
  await again.calls.stop();
  await again.ins.autostart.set(false);
  setup.stopServer();
  await setup.startServer();
  await waitFor(again.outs.status, "stopped");
  expect(await note().outs.text.get()).toBe("bread");
  await again.calls.start();
  await waitFor(shown(), "bread");

  // If somebody removes the note, the node gets a new one.
  const exists = async (id: string) => {
    const found = setup.user.discover("*", { id, internal: true });
    await found.ready;
    found.stop();
    return found.objects.length > 0;
  };
  await setup.user.removeObject("notes/hall.note");
  await waitFor(shown(), "");
  await waitFor(again.outs.status, "running");
  await note().calls.write({ text: "salt" });
  await waitFor(shown(), "salt");

  await again.ins.draft.set({ nodes: {}, links: {} });
  await again.calls.deploy();
  expect(await exists("notes/hall.note")).toBe(false);
  await again.ins.draft.set(content("red"));
  await again.calls.deploy();
  expect(await exists("notes/hall.note")).toBe(true);
  await again.remove();
  await until(async () => !(await exists("notes/hall.note")));
  expect(setup.warnings).toEqual([]);
});

test("files from before are taken over once", async () => {
  const setup = new Setup();
  const write = (folder: string, name: string, content: object) => {
    mkdirSync(join(setup.folder, folder), { recursive: true });
    writeFileSync(join(setup.folder, folder, name), JSON.stringify(content));
  };
  write("functions", "function.Double.json", { version: 1, versions: { 1: DOUBLE } });
  const deployedBy = { device: "browser-1" };
  write("flows", "hall.json", { name: "Hall", draft: CONTENT, active: CONTENT, autostart: true, deployedBy });
  writeFileSync(join(setup.folder, "flows", "broken.json"), "{");

  await setup.startServer();
  expect(setup.warnings.splice(0).join()).toContain("broken.json is not used");
  const flow = setup.user.object("flow/hall", "Flow@1");
  await waitFor(flow.outs.status, "running");
  await waitFor(setup.user.object("flow/hall.double").port("outs.output"), 8);
  expect(await flow.outs.deployedBy.get()).toEqual(deployedBy as any);
  expect(existsSync(join(setup.folder, "flows"))).toBe(false);
  expect(readdirSync(setup.folder)).toHaveLength(2);

  await setup.restartAll();
  await until(async () => (await setup.user.object("flow/hall", "Flow@1").outs.status.get()) === "running", "running");
});

test("the name and the folder of a flow are saved, and make no difference to what it does", async () => {
  const setup = await Setup.start();
  const flow = await setup.newFlow("evening", { nodes: { one: { create: "logic.Constant@1", ins: { value: 1 } } }, links: {} });
  await flow.calls.deploy();
  const before = await flow.outs.active.get();
  const nameNow = () => setup.broker.snapshot().objects.find(({ id }) => id === flow.id)!.name;
  expect(await flow.ins.folder.get()).toBe("");
  await flow.ins.folder.set("Light/Hall");
  await flow.calls.rename({ name: " Evening light " });
  await flow.calls.rename({ name: "  " }); // Nothing is not a name.
  expect(nameNow()).toBe("Evening light");

  await setup.restartAll();
  const after = setup.user.object(flow.id, "Flow@1");
  await until(async () => (await after.outs.status.get()) === "running");
  expect(nameNow()).toBe("Evening light");
  expect(await after.ins.folder.get()).toBe("Light/Hall");
  expect(await after.outs.active.get()).toEqual(before);
});
