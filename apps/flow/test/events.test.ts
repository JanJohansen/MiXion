// Events in flows, and values at startup (DESIGN 9 and 11.4).

import { afterEach, expect, test } from "bun:test";
import { waitFor } from "@mixion/sdk/testing";
import type { FlowContent } from "../shared/flow";
import { cleanUp, Setup, until } from "./helpers";

afterEach(cleanUp);

const problemsOf = async (flow: any) => flow.outs.errors.get();

test("two buttons switch the same lamp, and a third sets its brightness", async () => {
  const setup = await Setup.start();
  const { told, id } = await setup.lamp("lamps");
  const buttons = setup.connect("buttons");
  const type = await buttons.defineType({ name: "x.Button", version: 1, events: { pressed: {} } });
  const [a, b, c] = await Promise.all(["a", "b", "c"].map((key) => buttons.share(type, { key })));
  const flow = await setup.newFlow("hall", {
    nodes: {
      a: { object: a!.id },
      b: { object: b!.id },
      c: { object: c!.id },
      dim: { create: "logic.Send@1", ins: { value: 20 } },
      lamp: { object: id },
    },
    links: {
      l1: { from: "a.pressed", to: "lamp.toggle" },
      l2: { from: "b.pressed", to: "lamp.toggle" },
      l3: { from: "c.pressed", to: "dim.send" },
      l4: { from: "dim.sent", to: "lamp.brightness" },
    },
  });
  await flow.calls.deploy();
  a!.events.pressed.emit();
  b!.events.pressed.emit();
  a!.events.pressed.emit();
  c!.events.pressed.emit();
  await until(() => told.length === 3);
  expect(told).toEqual([true, false, true]);
  await waitFor(setup.user.object(id).port("ins.brightness") as any, 20);
  expect(await problemsOf(flow)).toEqual({});
});

test("Start sends once when a flow starts, and not when changes are deployed", async () => {
  const setup = await Setup.start();
  const lamp = await setup.lamp("lamps");
  const content = (value: number): FlowContent => ({
    nodes: {
      start: { create: "logic.Start@1" },
      send: { create: "logic.Send@1", ins: { value } },
      lamp: { object: lamp.id },
    },
    links: { l1: { from: "start.started", to: "send.send" }, l2: { from: "send.sent", to: "lamp.brightness" } },
  });
  const flow = await setup.newFlow("hall", content(20));
  const brightness = setup.user.object(lamp.id).port("ins.brightness") as any;
  await flow.calls.deploy();
  await waitFor(brightness, 20);

  await brightness.set(50);
  await flow.ins.draft.set(content(30));
  await flow.calls.deploy();
  await Bun.sleep(40);
  expect(await brightness.get()).toBe(50);

  await flow.calls.stop();
  await flow.calls.start();
  await waitFor(brightness, 30);
  // Also by hand, and after a restart.
  await brightness.set(50);
  await (setup.user.object("flow/hall.start").port("calls.start") as any)();
  await waitFor(brightness, 30);
  await brightness.set(50);
  setup.stopServer();
  await setup.startServer();
  await waitFor(brightness, 30);
  expect(setup.warnings).toEqual([]);
});

test("an input that only gets events begins with its setting", async () => {
  const setup = await Setup.start();
  const flow = await setup.newFlow("hall", {
    nodes: {
      constant: { create: "logic.Constant@1", ins: { value: 1 } },
      send: { create: "logic.Send@1", ins: { value: 7 } },
    },
    links: { l1: { from: "send.sent", to: "constant.value" } },
  });
  await flow.calls.deploy();
  const out = setup.user.object("flow/hall.constant").port("outs.value");
  await waitFor(out, 1);
  await (setup.user.object("flow/hall.send").port("calls.send") as any)();
  await waitFor(out, 7);
  // A deploy of something else leaves it alone.
  await flow.ins.draft.patch({ nodes: { not: { create: "logic.Not@1" } } });
  await flow.calls.deploy();
  expect(await (out as any).get()).toBe(7);
});
