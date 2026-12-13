// Step 4 of docs/PLAN.md: the Host and the plugin format.

import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { type HubServer, startHub } from "@mixion/hub";
import { createHub, type Hub } from "@mixion/sdk";
import { createPlugin, findPlugins, type Host, startHost } from "../src";
import { findFile } from "../src/web";

const REPOSITORY = resolve(import.meta.dir, "../../..");

let root: string;
let server: HubServer;
let user: Hub;
let host: Host | undefined;
const log: string[] = [];

beforeEach(() => {
  log.length = 0;
  root = mkdtempSync(join(tmpdir(), "mixion-host-"));
  // Plugins find the SDK in the folders above, as they do in the real repository.
  symlinkSync(join(REPOSITORY, "node_modules"), join(root, "node_modules"), "junction");
  server = startHub({ port: 0 });
  user = createHub({ url: server.url, uid: "user", onWarning: (text) => log.push(text) });
});

afterEach(async () => {
  await host?.stop();
  host = undefined;
  user.close();
  await server.stop();
  rmSync(join(root, "node_modules"), { force: true, recursive: false });
  rmSync(root, { recursive: true, force: true });
});

function write(path: string, content: string | object): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), typeof content === "string" ? content : JSON.stringify(content));
}

async function start(): Promise<Host> {
  host = await startHost({
    root,
    hubUrl: server.url,
    port: 0,
    firstDelayMs: 50,
    log: (text) => log.push(text),
  });
  return host;
}

async function until(condition: () => unknown): Promise<void> {
  const end = Date.now() + 15_000;
  while (!condition()) {
    if (Date.now() > end) throw new Error(`Did not happen in time: ${condition}\n${log.join("\n")}`);
    await Bun.sleep(10);
  }
}

const SERVER = `
  import { createHub } from "@mixion/sdk";
  const hub = createHub({ url: process.env.MIXION_URL, uid: process.env.MIXION_UID });
  const lamp = await hub.share("Lamp@1", { key: "lamp" });
  lamp.ins.on.onChange((on) => lamp.outs.on.set(on));
  lamp.calls.identify.handle(() => { setTimeout(() => { throw new Error("broken on purpose"); }); });
`;

test(
  "a crashing plugin is restarted, and does not affect the hub or other plugins",
  async () => {
    for (const id of ["good", "bad"]) {
      write(`plugins/${id}/package.json`, { name: id, mixion: { api: 1, title: id, server: "./index.ts" } });
      write(`plugins/${id}/index.ts`, SERVER);
    }
    write("plugins/hopeless/package.json", { mixion: { api: 1, server: "./index.ts" } });
    write("plugins/hopeless/index.ts", "throw new Error('never starts')");
    await start();

    const lamps = user.discover("Lamp@1");
    await until(() => lamps.objects.length === 2);
    const good = user.object("plugin-good/lamp", "Lamp@1");
    const bad = user.object("plugin-bad/lamp", "Lamp@1");
    const changes: string[] = [];
    lamps.on("changed", ({ id, online }) => changes.push(`${id} ${online}`));
    const stale: boolean[] = [];
    good.outs.on.subscribe((_, info) => stale.push(info.stale));

    let plugins: Record<string, { program: string; restarts: number }> = {};
    user.object("host/host").port("outs.plugins").subscribe((value) => (plugins = value ?? {}));
    await until(() => plugins.bad?.program === "running");
    await bad.calls.identify();
    await until(() => changes.includes("plugin-bad/lamp true"));
    expect(changes).toEqual(["plugin-bad/lamp false", "plugin-bad/lamp true"]);
    await bad.ins.on.set(true); // it works again
    await good.ins.on.set(true);
    await until(() => plugins.bad!.restarts === 1 && plugins.bad!.program === "running");
    expect(plugins.good).toMatchObject({ program: "running", restarts: 0 });
    expect(stale).not.toContain(true);
    expect(user.status).toBe("online");

    await until(() => plugins.hopeless!.restarts >= 2);
    expect(log.join()).toContain("never starts");
    expect(log.join()).toContain("broken on purpose");

    await user.object("host/host").port("calls.restart")({ plugin: "good" });
    await until(() => plugins.good!.restarts === 1 && plugins.good!.program === "running");
    expect(user.object("host/host").port("calls.restart")({ plugin: "x" })).rejects.toThrow("no plugin");
  },
  30_000,
);

test(
  "a new plugin made from the template shows its web app and shares an object",
  async () => {
    cpSync(join(REPOSITORY, "templates", "plugin"), join(root, "templates", "plugin"), {
      recursive: true,
      filter: (path) => !/node_modules|dist/.test(path),
    });
    const folder = createPlugin(root, "my-plugin");
    expect(() => createPlugin(root, "my-plugin")).toThrow("already");
    expect(() => createPlugin(root, "../evil")).toThrow("name");
    expect(existsSync(join(folder, "web", "App.vue"))).toBeTrue();

    const { url } = await start();
    const counters = user.discover("my-plugin.Counter@1");
    await until(() => counters.objects.length === 1);
    expect(counters.objects[0]!.name).toBe("My plugin counter");
    expect(await counters.objects[0]!.port("calls.add")()).toEqual({ count: 1 });

    const page = await fetch(`${url}/apps/my-plugin/`);
    const html = await page.text();
    expect(html).toContain("<title>My plugin</title>");
    const script = /src="\.\/([^"]+\.js)"/.exec(html)![1];
    const code = await fetch(`${url}/apps/my-plugin/${script}`);
    expect(code.headers.get("content-type")).toContain("javascript");
    expect(await code.text()).toContain("my-plugin.Counter@1");
    expect(await (await fetch(`${url}/mixion.json`)).json()).toEqual({ hub: server.url });
    expect(await (await fetch(url)).text()).toContain('href="/apps/my-plugin/"');
  },
  60_000,
);

test("a plugin with mistakes is reported, and the others are used", () => {
  write("plugins/ok/package.json", { mixion: { api: 1, web: "./web" } });
  write("plugins/future/package.json", { mixion: { api: 2 } });
  write("plugins/outside/package.json", { mixion: { api: 1, server: "../ok/index.ts" } });
  write("plugins/broken/package.json", "{");
  write("plugins/Wrong Name/package.json", { mixion: { api: 1 } });
  write("plugins/other/package.json", { name: "not a plugin" });
  write("apps/ok/package.json", { mixion: { api: 1 } });
  const problems: string[] = [];
  const plugins = findPlugins(root, (text) => problems.push(text));
  expect(plugins.map(({ id }) => id)).toEqual(["ok"]);
  expect(problems).toHaveLength(5);
});

test("only files inside the web app are served", () => {
  write("app/index.html", "app");
  write("app/assets/a.js", "a");
  write("secret.txt", "secret");
  write("app-other/b.js", "b");
  const folder = join(root, "app");
  expect(findFile(folder, "/")).toBe(join(folder, "index.html"));
  expect(findFile(folder, "/assets/a.js")).toBe(join(folder, "assets", "a.js"));
  expect(findFile(folder, "/some/view")).toBe(join(folder, "index.html"));
  for (const path of [
    "/../secret.txt",
    "/%2e%2e/secret.txt",
    "/..%2fsecret.txt",
    "/..%5csecret.txt",
    "/../app-other/b.js",
    "/C:/Windows/win.ini",
    "/missing.js",
    "/%",
    "/a%00.js",
  ]) {
    expect([path, findFile(folder, path)]).toEqual([path, null]);
  }
});
