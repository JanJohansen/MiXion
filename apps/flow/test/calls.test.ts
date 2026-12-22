// Call outputs in a flow that runs, with the node Tool and what an agent gets from it (DESIGN 9 and 14.7).

import { afterEach, expect, test } from "bun:test";
import { House } from "@mixion/agent";
import ai from "@mixion/node-types-ai";
import { waitFor } from "@mixion/sdk/testing";
import type { FlowContent } from "../shared/flow";
import { cleanUp, Setup, until } from "./helpers";

afterEach(cleanUp);

const OUTSIDE: FlowContent = {
  nodes: {
    tool: { create: "ai.Tool@2", ins: { name: "Outside", description: "Tells how warm it is" } },
    sensor: { object: "home/garden" },
    answer: { create: "logic.Text@1", ins: { text: "It is {a} degrees" } },
    lamp: { object: "home/lamp" },
  },
  links: {
    warm: { from: "sensor.temperature", to: "answer.a" },
    run: { from: "tool.run", to: "answer.send" },
    used: { from: "tool.used", to: "lamp.toggle" },
  },
};

async function start() {
  const setup = await Setup.start(ai);
  const home = setup.connect("home");
  const garden = await home.share("TemperatureSensor@1", { key: "garden" });
  const lamp = { told: 0 };
  const light = await home.share("Lamp@1", { key: "lamp" });
  light.calls.toggle.handle(() => void lamp.told++);
  const flow = await setup.newFlow("outside", OUTSIDE);
  const house = new House(setup.connect("agent"));
  await house.ready();
  const tool = () => house.tools({ all: { access: "use" } }).find(({ name }) => name === "flow_outside");
  const deploy = async () => {
    await flow.calls.deploy();
    await until(tool);
  };
  const use = (text = "") => tool()!.run({ text }, async () => "");
  return { setup, garden, lamp, flow, deploy, use };
}

test("an agent gets the text of the flow, and an event starts something else", async () => {
  const { setup, garden, lamp, flow, deploy, use } = await start();
  await deploy();
  // What goes wrong is told to the agent, and shown in the flow.
  await expect(use()).rejects.toThrow("not known yet");
  await until(async () => (await flow.outs.errors.get())?.["links.run"]?.includes("not known yet"));
  garden.outs.temperature.set(12);
  await waitFor(setup.user.object("flow/outside.answer").port("outs.text") as never, "It is 12 degrees");
  expect(await Promise.all([use(), use()])).toEqual(["It is 12 degrees", "It is 12 degrees"]);
  await until(async () => Object.keys((await flow.outs.errors.get()) ?? {}).length === 0);
  expect(lamp.told).toBe(3);

  // Without the link, the agent is only told that it was used.
  await flow.ins.draft.patch({ links: { run: null } });
  await deploy();
  expect(await use()).toBe("Done.");
  expect(setup.warnings).toEqual([]);
});

test("an agent that waits is told when the flow stops", async () => {
  const { setup, flow, deploy, use } = await start();
  const slow = setup.connect("slow");
  const type = await slow.defineType({ name: "acme.Slow", version: 1, calls: { ask: { seconds: 100, result: { text: "string" } } } });
  const asked: string[] = [];
  (await slow.share(type, { key: "slow" })).calls.ask.handle((_, { by }) => {
    asked.push(by.client);
    return new Promise(() => {});
  });
  await flow.ins.draft.patch({ nodes: { slow: { object: "slow/slow" } }, links: { run: { to: "slow.ask" } } });
  await deploy();
  const waiting = use().catch((error) => error.message);
  await until(() => asked.length === 1);
  // The call is made by whoever deployed the flow.
  expect(asked).toEqual(["user"]);
  await flow.calls.stop();
  expect(await waiting).toContain("The flow was stopped");
});

test("two flows cannot link the same call output, and the second one tells why", async () => {
  const { setup, deploy, flow } = await start();
  const home = setup.connect("bells");
  const type = await home.defineType({ name: "acme.Bell", version: 1, callers: { ring: {} } });
  const bell = await home.share(type, { key: "bell" });
  await deploy();
  const nodes = { bell: { object: bell.id }, send: { create: "logic.Send@1", ins: { value: 1 } } };
  const links = { l1: { from: "bell.ring", to: "send.send" } };
  const [first, second] = [await setup.newFlow("first", { nodes, links }), await setup.newFlow("second", { nodes, links })];
  await first.calls.deploy();
  await second.calls.deploy();
  await bell.callers.ring();
  expect(await first.outs.errors.get()).toEqual({});
  await until(async () => (await second.outs.errors.get())?.["links.l1"]);
  // It works as soon as the first one lets go.
  await first.calls.stop();
  await setup.user.object("flow/second", "Flow@1").calls.deploy();
  await until(async () => Object.keys((await second.outs.errors.get())!).length === 0);
  await bell.callers.ring();
  expect(await flow.outs.errors.get()).toEqual({});
});
