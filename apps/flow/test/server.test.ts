// Step 6 of docs/archive/STEPS.md: flows that run without an editor.

import { afterEach, expect, test } from "bun:test";
import { defineNodeType } from "@mixion/sdk/node-type";
import { waitFor } from "@mixion/sdk/testing";
import type { FlowContent } from "../shared/flow";
import { cleanUp, type Flow, Setup, until } from "./helpers";

afterEach(cleanUp);

const status = (flow: Flow, expected: string) => waitFor(flow.outs.status, expected);

const motionLight = (seconds: number): FlowContent => ({
  nodes: {
    motion: { object: "hall/sensor" },
    delay: { create: "time.OffDelay@1", ins: { seconds } },
    lamp: { object: "ceiling/lamp" },
  },
  links: {
    l1: { from: "motion.on", to: "delay.input" },
    l2: { from: "delay.output", to: "lamp.on" },
  },
  layout: { motion: [40, 80] },
});

test("a motion sensor, an OffDelay and a lamp work with the editor closed", async () => {
  const setup = await Setup.start();
  const { sensor } = await setup.sensor("hall", false);
  const lamp = await setup.lamp("ceiling");
  const flow = await setup.newFlow("hall", motionLight(0.1));
  expect(await flow.outs.status.get()).toBe("stopped");
  await flow.calls.deploy();
  await status(flow, "running");
  setup.user.close();

  await until(() => lamp.told.length === 1);
  sensor.outs.on.set(true);
  await until(() => lamp.told.length === 2);
  sensor.outs.on.set(false);
  await Bun.sleep(30);
  expect(lamp.told).toEqual([false, true]);
  await until(() => lamp.told.length === 3);
  expect(lamp.told).toEqual([false, true, false]);
  expect(setup.warnings).toEqual([]);
});

test("a flow continues after the flow server has restarted", async () => {
  const setup = await Setup.start();
  const { sensor } = await setup.sensor("hall", false);
  const lamp = await setup.lamp("ceiling");
  const flow = await setup.newFlow("hall", motionLight(0.05));
  await flow.calls.deploy();
  await flow.ins.draft.patch({ layout: { lamp: [1, 2] } });
  setup.stopServer();
  await setup.startServer();
  await status(flow, "running");
  sensor.outs.on.set(true);
  await until(() => lamp.told.at(-1) === true);
  expect((await flow.ins.draft.get())?.layout).toEqual({ motion: [40, 80], lamp: [1, 2] });
  expect((await flow.outs.active.get())?.layout).toEqual({ motion: [40, 80] });

  // A flow that is not to start by itself.
  await flow.ins.autostart.set(false);
  setup.stopServer();
  await setup.startServer();
  await status(flow, "stopped");
  await until(() => setup.broker.stats.links === 0);
  await flow.calls.start();
  await status(flow, "running");
});

test("deploying an invalid flow lists the problems, and leaves the active one running", async () => {
  const setup = await Setup.start();
  const { sensor } = await setup.sensor("hall", false);
  const lamp = await setup.lamp("ceiling");
  const flow = await setup.newFlow("hall", motionLight(0));
  await flow.calls.deploy();
  await flow.ins.draft.patch({
    nodes: { number: { create: "math.Scale@1" } },
    links: { l2: { from: "number.output" }, l3: { from: "motion.nothing", to: "number.input" } },
  });
  const error = await flow.calls.deploy().catch((error) => error);
  expect(error.message).toContain("links.l2: number.output cannot be linked to lamp.on. The types do not fit");
  expect(error.message).toContain('links.l3: Switchable@1 has no output, event or call output "nothing"');
  expect(Object.keys((await flow.outs.errors.get())!)).toEqual(["draft.links.l2", "draft.links.l3"]);
  expect(await flow.outs.status.get()).toBe("running");
  sensor.outs.on.set(true);
  await until(() => lamp.told.at(-1) === true);

  // The problems disappear while somebody corrects the draft.
  await flow.ins.draft.patch({ links: { l2: { from: "delay.output" }, l3: null } });
  await waitFor(flow.outs.errors, {});
  await flow.calls.deploy();
});

test("changing one node does not reset a timer in another", async () => {
  const setup = await Setup.start();
  const { sensor } = await setup.sensor("hall", true);
  const lamp = await setup.lamp("ceiling");
  const flow = await setup.newFlow("hall", motionLight(1));
  await flow.calls.deploy();
  await until(() => lamp.told.at(-1) === true);
  const startedAt = Date.now();
  sensor.outs.on.set(false);
  await Bun.sleep(700);
  const before = setup.broker.stats.objects;
  await flow.ins.draft.patch({
    nodes: { other: { create: "logic.Constant@1", ins: { value: 5 } } },
    links: { l3: { from: "other.value", to: "lamp.brightness" } },
  });
  await flow.calls.deploy();
  expect(setup.broker.stats.objects).toBe(before + 1);
  expect(lamp.told).toEqual([true]);
  await until(() => lamp.told.at(-1) === false);
  const took = Date.now() - startedAt;
  expect(took).toBeGreaterThanOrEqual(990);
  expect(took).toBeLessThan(1690); // At least 1700 if it had started over
});

test("a lamp in a flow can be switched by hand, until the flow sends a new value", async () => {
  const setup = await Setup.start();
  const { sensor } = await setup.sensor("hall", false);
  const lamp = await setup.lamp("ceiling");
  const flow = await setup.newFlow("hall", motionLight(0));
  await flow.calls.deploy();
  await until(() => lamp.told.length === 1);
  await setup.user.object(lamp.id).ins.on!.set(true);
  expect(lamp.told).toEqual([false, true]);
  const isOverridden = () => [...overridden.values()].some(Boolean);
  const overridden = new Map<string, boolean>();
  setup.user.links.watch((link) => void overridden.set(link.id, link.overridden));
  await until(isOverridden);
  expect(await flow.outs.status.get()).toBe("running");
  sensor.outs.on.set(true);
  await until(() => !isOverridden());
  sensor.outs.on.set(false);
  await until(() => lamp.told.at(-1) === false);
});

test("a missing device gives a problem, and the flow recovers when it appears", async () => {
  const setup = await Setup.start();
  const { sensor } = await setup.sensor("hall", true);
  const flow = await setup.newFlow("hall", motionLight(0));
  await flow.calls.deploy();
  await status(flow, "error");
  expect(await flow.outs.errors.get()).toEqual({ "nodes.lamp": "There is no object ceiling/lamp" });

  const lamp = await setup.lamp("ceiling");
  await status(flow, "running");
  await until(() => lamp.told.at(-1) === true);
  lamp.hub.close();
  await status(flow, "error");
  expect(await flow.outs.errors.get()).toEqual({ "nodes.lamp": "It is offline" });
  await Bun.sleep(60); // longer than the hub keeps objects without links
  const again = await setup.lamp("ceiling");
  await status(flow, "running");
  await until(() => again.told.at(-1) === true);
  sensor.outs.on.set(false);
  await until(() => again.told.at(-1) === false);
});

test("a device that comes back as something else gives a problem with its link", async () => {
  const setup = await Setup.start();
  await setup.sensor("hall", true);
  const lamp = await setup.lamp("ceiling");
  const flow = await setup.newFlow("hall", motionLight(0));
  await flow.calls.deploy();
  lamp.hub.close();
  const hub = setup.connect("ceiling");
  await until(() => hub.status === "online");
  await hub.share("TemperatureSensor@1", { key: "lamp" });
  await until(async () => (await flow.outs.errors.get())?.["links.l2"]);
  expect((await flow.outs.errors.get())?.["links.l2"]).toBe('TemperatureSensor@1 has no "on"');
  expect((await flow.outs.errors.get())?.["draft.links.l2"]).toContain("has no input or call");
});

test("stopping a flow removes its nodes and links, and nothing else", async () => {
  const setup = await Setup.start();
  const { sensor } = await setup.sensor("hall", true);
  const lamp = await setup.lamp("ceiling");
  await setup.user.link("hall/sensor#outs.on", "ceiling/lamp#ins.brightness").catch(() => {});
  const own = await setup.user.share("Switchable@1", { key: "own" });
  await setup.user.link("hall/sensor#outs.on", own.ins.on);
  const before = setup.broker.stats;
  const flow = await setup.newFlow("hall", motionLight(0));
  await flow.calls.deploy();
  await until(() => lamp.told.at(-1) === true);
  expect(setup.broker.stats.links).toBe(before.links + 2);
  await flow.calls.stop();
  await status(flow, "stopped");
  expect(setup.broker.stats).toEqual({ ...before, objects: before.objects + 1 }); // the flow itself
  sensor.outs.on.set(false);
  await until(() => own.ins.on.value === false);
  expect(lamp.told).toEqual([true]); // It keeps what it has.

  await flow.calls.start();
  await flow.remove();
  await until(() => setup.broker.stats.objects === before.objects);
  expect(setup.broker.stats.links).toBe(before.links);
});

test("a setting is changed without a restart, and an input without its link gets its setting", async () => {
  const setup = await Setup.start();
  await setup.sensor("hall", true);
  const nodes = {
    sensor: { object: "hall/sensor" },
    select: { create: "logic.Select@1", ins: { condition: false, yes: "a", no: "b" } },
  };
  const links = { l1: { from: "sensor.on", to: "select.condition" } };
  const flow = await setup.newFlow("f", { nodes, links });
  await flow.calls.deploy();
  const output = setup.user.object("flow/f.select").outs.output!;
  let restarts = 0;
  setup.user.discover("logic.Select", { internal: true }).on("removed", () => restarts++);
  await waitFor(output, "a");
  await flow.ins.draft.patch({ nodes: { select: { ins: { yes: "A" } } } });
  await flow.calls.deploy();
  await waitFor(output, "A");
  await flow.ins.draft.patch({ links: { l1: null } });
  await flow.calls.deploy();
  await waitFor(output, "b");
  await flow.ins.draft.patch({ nodes: { select: { ins: { condition: null } } } });
  await flow.calls.deploy();
  await waitFor(output, null);
  expect(restarts).toBe(0);

  await flow.ins.draft.patch({ nodes: { select: { create: "logic.Not@1", ins: null } } });
  await flow.calls.deploy();
  expect(restarts).toBe(1);
  await waitFor(flow.outs.status, "running");
});

test("a lamp does not flash when a flow starts", async () => {
  const setup = await Setup.start();
  await setup.sensor("a", true);
  await setup.sensor("b", true);
  await setup.sensor("c", false);
  const lamp = await setup.lamp("ceiling");
  const flow = await setup.newFlow("f", {
    // In an order that would be wrong.
    links: {
      l1: { from: "or.output", to: "lamp.on" },
      l2: { from: "and.output", to: "or.input" },
      l3: { from: "a.on", to: "and.input" },
      l4: { from: "b.on", to: "and.input" },
      l5: { from: "c.on", to: "and.input" },
    },
    nodes: {
      lamp: { object: "ceiling/lamp" },
      or: { create: "logic.Or@1" },
      and: { create: "logic.And@1" },
      a: { object: "a/sensor" },
      b: { object: "b/sensor" },
      c: { object: "c/sensor" },
    },
  });
  await flow.calls.deploy();
  await until(() => lamp.told.length > 0);
  setup.stopServer();
  await setup.startServer();
  await status(flow, "running");
  await Bun.sleep(30);
  expect(lamp.told).not.toContain(true);
  expect(lamp.told).not.toContain(null);
});

test("another link to the same input is a problem, until it has gone", async () => {
  const setup = await Setup.start();
  const { id } = await setup.sensor("hall", true);
  const lamp = await setup.lamp("ceiling");
  const other = await setup.user.link(`${id}#outs.on`, `${lamp.id}#ins.on`);
  const flow = await setup.newFlow("hall", motionLight(0));
  await flow.calls.deploy();
  await status(flow, "error");
  expect((await flow.outs.errors.get())!["links.l2"]).toContain("already has a link");
  await other.remove();
  await status(flow, "running");
});

test("flows can be changed while others are being started", async () => {
  const setup = await Setup.start();
  await setup.sensor("hall", true);
  const flows = await Promise.all(
    Array.from({ length: 10 }, (_, index) =>
      setup.newFlow(`flow${index}`, {
        nodes: { s: { object: "hall/sensor" }, not: { create: "logic.Not@1" } },
        links: { l: { from: "s.on", to: "not.input" } },
      }),
    ),
  );
  await Promise.all(flows.map((flow) => flow.calls.deploy()));
  await Promise.all(flows.slice(0, 5).map((flow) => flow.calls.stop()));
  for (const [index, flow] of flows.entries()) {
    await status(flow, index < 5 ? "stopped" : "running");
    if (index >= 5) await waitFor(setup.user.object(`flow/flow${index}.not`).outs.output!, false);
  }
  expect(setup.broker.stats.links).toBe(5);
  expect(setup.warnings).toEqual([]);
});

test("objects that another program creates for a flow are made again when it comes back", async () => {
  const setup = await Setup.start();
  const offer = async () => {
    const hub = setup.connect("media");
    const type = await hub.defineType({ name: "acme.Player", version: 1, ins: { title: "string" } });
    const titles: unknown[] = [];
    await hub.offer(type, {}, (player) => void titles.push(player.ins.title.value));
    return { hub, titles };
  };
  const first = await offer();
  const flow = await setup.newFlow("film", {
    nodes: { player: { create: "acme.Player@1", ins: { title: "Alien" } } },
  });
  await flow.calls.deploy();
  expect(first.titles).toEqual(["Alien"]);
  first.hub.close();
  await status(flow, "error");
  const second = await offer();
  await status(flow, "running");
  expect(second.titles).toEqual(["Alien"]);

  // A new flow server does not know the old player, and starts over.
  setup.stopServer();
  await setup.startServer();
  await status(flow, "running");
  expect(second.titles).toEqual(["Alien", "Alien"]);
});

test("a mistake in one node type does not affect the others", async () => {
  const broken = defineNodeType(
    { name: "acme.Broken", version: 1, ins: { input: "boolean" }, outs: { output: "boolean" } },
    {
      label: "Broken",
      category: "Test",
      run: () => {
        throw new Error("on purpose");
      },
    },
  );
  const setup = await Setup.start([broken, { ...broken, type: { name: "no good", version: 1 } }]);
  expect(setup.warnings.splice(0).join()).toContain("The node type no good is not used");
  const flow = await setup.newFlow("f", {
    nodes: { bad: { create: "acme.Broken@1" }, good: { create: "logic.Not@1", ins: { input: true } } },
  });
  await flow.calls.deploy();
  await status(flow, "error");
  expect(await flow.outs.errors.get()).toEqual({ "nodes.bad": "It could not be created: on purpose" });
  await waitFor(setup.user.object("flow/f.good").outs.output!, false);
});

test("a flow needs a key that can be a file name, and cannot start before it is deployed", async () => {
  const setup = await Setup.start();
  expect(setup.newFlow("../up", {})).rejects.toThrow("lower-case letters");
  const flow = await setup.newFlow("f", {});
  expect(flow.calls.start()).rejects.toThrow("has not been deployed");
  await flow.calls.deploy();
  await status(flow, "running");
});

test("a stream goes through a link of a flow, and its source works only while somebody receives", async () => {
  const setup = await Setup.start();
  const writer = setup.connect("writer");
  const reader = setup.connect("reader");
  const Writer = await writer.defineType({ name: "x.Writer", version: 1, outs: { text: "text", other: "text" } });
  const Reader = await reader.defineType({ name: "x.Reader", version: 1, ins: { text: "text", loud: { type: "boolean", default: false } } });
  const source = await writer.share(Writer, { key: "a" });
  await reader.offer(Reader, {}, (node) => {
    const stop = node.ins.text.listen((text) => heard.push(text), { onClose: () => heard.push("(closed)") });
    return stop;
  });
  const heard: string[] = [];
  const nodes = { writer: { object: source.id }, reader: { create: "x.Reader@1" } };
  const flow = await setup.newFlow("speak", { nodes, links: { l1: { from: "writer.text", to: "reader.text" } } });
  await flow.calls.deploy();
  await status(flow, "running");
  await until(() => source.outs.text.isActive);
  source.outs.text.write("Hello");
  source.outs.other.write("Not this");
  await until(() => heard.length === 1);
  expect(heard).toEqual(["Hello"]);

  // Without its link, the input has no value to go back to.
  await flow.ins.draft.set({ nodes });
  await flow.calls.deploy();
  await until(() => !source.outs.text.isActive);
  await until(() => heard.length === 2);
  expect(heard).toEqual(["Hello", "(closed)"]);
  await status(flow, "running");
  expect(await flow.outs.errors.get()).toEqual({});
  expect(setup.warnings).toEqual([]);
});
