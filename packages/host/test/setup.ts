// What the tests of the Host have in common. They are in several files, since each test has a hub and
// a folder of its own, and only files run side by side.

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { type HubServer, startHub } from "@mixion/hub";
import { NOTHING } from "@mixion/core";
import { createHub, type Hub, memoryKey } from "@mixion/sdk";
import { Approvals, findPlugins, type Host, type HostOptions, startHost } from "../src";

const HUB_KEY = "the key of the Host";
export const REPOSITORY = resolve(import.meta.dir, "../../..");

export let root: string;
export let server: HubServer;
export let user: Hub;
export let host: Host | undefined;
export const log: string[] = [];

/** For beforeEach in each file. Here it would only work in the first file that uses this one. */
export async function prepare(): Promise<void> {
  log.length = 0;
  root = mkdtempSync(join(tmpdir(), "mixion-host-"));
  // Plugins find the SDK in the folders above, as they do in the real repository.
  symlinkSync(join(REPOSITORY, "node_modules"), join(root, "node_modules"), "junction");
  const permissions = { ...NOTHING, share: ["mixion.Host", "Plugins", "Network"], admin: true };
  server = startHub({ port: 0, trusted: [{ uid: "host", key: HUB_KEY, permissions }] });
  const onWarning = (text: string) => log.push(text);
  user = createHub({ url: server.url, uid: "user", keys: memoryKey(), onWarning });
  await until(() => user.status === "waiting");
  await user.setUp(server.setupCode!);
}

/** For afterEach in each file. */
export async function cleanUp(): Promise<void> {
  await host?.stop();
  host = undefined;
  user.close();
  await server.stop();
  rmSync(join(root, "node_modules"), { force: true, recursive: false });
  rmSync(root, { recursive: true, force: true });
}

export function write(path: string, content: string | object): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), typeof content === "string" ? content : JSON.stringify(content));
}

export async function start(more: Partial<HostOptions> = {}): Promise<Host> {
  host = await startHost({
    root,
    data: join(root, "data"),
    hubUrl: server.url,
    hubKey: HUB_KEY,
    port: 0,
    firstDelayMs: 50,
    log: (text) => log.push(text),
    ...more,
  });
  return host;
}

export function approve(...ids: string[]): void {
  const approvals = new Approvals(join(root, "data"));
  for (const plugin of findPlugins(root, () => {})) if (ids.includes(plugin.id)) approvals.approve(plugin);
}

export async function until(condition: () => unknown): Promise<void> {
  const end = Date.now() + 15_000;
  while (!condition()) {
    if (Date.now() > end) throw new Error(`Did not happen in time: ${condition}\n${log.join("\n")}`);
    await Bun.sleep(10);
  }
}

export const SERVER = `
  import { createHub } from "@mixion/sdk";
  const hub = createHub({ url: process.env.MIXION_URL, uid: process.env.MIXION_UID, key: process.env.MIXION_KEY });
  const lamp = await hub.share("Lamp@1", { key: "lamp" });
  lamp.ins.on.onChange((on) => lamp.outs.on.set(on));
  lamp.calls.identify.handle(() => { setTimeout(() => { throw new Error("broken on purpose"); }); });
`;
