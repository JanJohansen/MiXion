// Flows are saved by the hub, and were files before.

import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { waitFor } from "@mixion/sdk/testing";
import { Setup, until } from "./helpers";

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
