// Step 4 of docs/PLAN.md: the Host and the plugin format.

import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { type HubServer, startHub } from "@mixion/hub";
import { type Json, NOTHING } from "@mixion/core";
import { createHub, type Hub, memoryKey } from "@mixion/sdk";
import { addPlugin, Approvals, createPlugin, findPlugins, type Host, startHost } from "../src";
import { aboutOf } from "../src/about";
import { describePlugin } from "../src/approvals";
import { readFound, startDetect } from "../src/detect";
import { parseSettings, SettingsStore } from "../src/settings";
import { findFile } from "../src/web";

const HUB_KEY = "the key of the Host";
const REPOSITORY = resolve(import.meta.dir, "../../..");

let root: string;
let server: HubServer;
let user: Hub;
let host: Host | undefined;
const log: string[] = [];

beforeEach(async () => {
  log.length = 0;
  root = mkdtempSync(join(tmpdir(), "mixion-host-"));
  // Plugins find the SDK in the folders above, as they do in the real repository.
  symlinkSync(join(REPOSITORY, "node_modules"), join(root, "node_modules"), "junction");
  const permissions = { ...NOTHING, share: ["mixion.Host", "Plugins"], admin: true };
  server = startHub({ port: 0, trusted: [{ uid: "host", key: HUB_KEY, permissions }] });
  const onWarning = (text: string) => log.push(text);
  user = createHub({ url: server.url, uid: "user", keys: memoryKey(), onWarning });
  await until(() => user.status === "waiting");
  await user.setUp(server.setupCode!);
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
    data: join(root, "data"),
    hubUrl: server.url,
    hubKey: HUB_KEY,
    port: 0,
    firstDelayMs: 50,
    log: (text) => log.push(text),
  });
  return host;
}

function approve(...ids: string[]): void {
  const approvals = new Approvals(join(root, "data"));
  for (const plugin of findPlugins(root, () => {})) if (ids.includes(plugin.id)) approvals.approve(plugin);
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
  const hub = createHub({ url: process.env.MIXION_URL, uid: process.env.MIXION_UID, key: process.env.MIXION_KEY });
  const lamp = await hub.share("Lamp@1", { key: "lamp" });
  lamp.ins.on.onChange((on) => lamp.outs.on.set(on));
  lamp.calls.identify.handle(() => { setTimeout(() => { throw new Error("broken on purpose"); }); });
`;

test(
  "a crashing plugin is restarted, and does not affect the hub or other plugins",
  async () => {
    for (const id of ["good", "bad"]) {
      write(`plugins/${id}/package.json`, {
        name: id,
        mixion: { api: 1, title: id, server: "./index.ts", permissions: { share: ["Lamp"] } },
      });
      write(`plugins/${id}/index.ts`, SERVER);
    }
    write("plugins/hopeless/package.json", { mixion: { api: 1, server: "./index.ts" } });
    write("plugins/hopeless/index.ts", "throw new Error('never starts')");
    approve("good", "bad", "hopeless");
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

    const { restart } = user.object("host/plugins", "Plugins@1").calls;
    await restart({ plugin: "good" });
    await until(() => plugins.good!.restarts === 1 && plugins.good!.program === "running");
    expect(restart({ plugin: "x" })).rejects.toThrow("no plugin");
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

    approve("my-plugin");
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
    expect(await (await fetch(`${url}/mixion.json`)).json()).toMatchObject({ hub: server.url });
    expect(await (await fetch(url)).text()).toContain('href="/apps/my-plugin/"');

    const { operators } = findPlugins(root, () => {})[0]!;
    const { default: nodes } = await import(operators!);
    expect(nodes.map(({ type }: { type: { name: string } }) => type.name)).toEqual(["my-plugin.Average"]);
  },
  60_000,
);

test(
  "a plugin starts when it has been approved, and again if it asks for more",
  async () => {
    const manifest = (share: string[]) => ({
      mixion: { api: 1, title: "Lamp", server: "./index.ts", permissions: { share } },
    });
    write("plugins/lamp/package.json", manifest(["Lamp"]));
    write("plugins/lamp/index.ts", SERVER);
    write("apps/own/package.json", manifest(["Lamp"]));
    write("apps/own/index.ts", SERVER);

    let plugins: Record<string, { program: string }> = {};
    user.object("host/host").port("outs.plugins").subscribe((value) => (plugins = value ?? {}));
    const lamps = user.discover("Lamp@1");
    const isOnline = (id: string) => lamps.objects.some((lamp) => lamp.id === `plugin-${id}/lamp` && lamp.online);
    await start();
    await until(() => plugins.lamp?.program === "unapproved" && isOnline("own"));
    expect(log.join()).toContain("bun mixion plugin approve lamp");
    expect(isOnline("lamp")).toBeFalse();
    await host!.stop();

    approve("lamp");
    await start();
    await until(() => isOnline("lamp"));
    const devices = user.object("hub/devices", "Devices@1");
    const permissionsOf = async (uid: string) => (await devices.outs.devices.get())![uid]!.permissions;
    expect(await permissionsOf("plugin-lamp")).toEqual({ ...NOTHING, share: ["Lamp"] });

    // What an administrator changes is kept when it starts again.
    const changed = { ...NOTHING, share: ["Lamp"], read: ["Switchable"] };
    await devices.calls.change({ uid: "plugin-lamp", permissions: changed });
    await host!.stop();
    await until(() => !isOnline("lamp"));
    await start();
    await until(() => isOnline("lamp"));
    expect(await permissionsOf("plugin-lamp")).toEqual(changed);
    await host!.stop();

    write("plugins/lamp/package.json", manifest(["Lamp", "x.DoorLock"]));
    await start();
    await until(() => plugins.lamp?.program === "unapproved");
  },
  40_000,
);

test("nothing in a plugin is used before it is approved", async () => {
  const manifest = { scripts: { build: "bun build.ts" }, mixion: { api: 1, web: "./web", operators: "./ops.ts" } };
  write("plugins/radio/package.json", manifest);
  write("plugins/radio/build.ts", `require("fs").writeFileSync("ran", "")`);
  write("plugins/radio/web/index.html", "radio");
  write("operators/own/package.json", { mixion: { api: 1, operators: "./index.ts" } });
  write("apps/show/package.json", { mixion: { api: 1, server: "./index.ts", permissions: { share: ["*"] } } });
  write(
    "apps/show/index.ts",
    `import { createHub } from "@mixion/sdk";
     const hub = createHub({ url: process.env.MIXION_URL, uid: process.env.MIXION_UID, key: process.env.MIXION_KEY });
     const type = await hub.defineType({ name: "x.Show", version: 1, outs: { operators: "any", data: "string" } });
     const show = await hub.share(type, { key: "show" });
     show.outs.operators.set(JSON.parse(process.env.MIXION_OPERATORS));
     show.outs.data.set(process.env.MIXION_DATA);`,
  );
  const shown = async () => {
    const shows = user.discover("x.Show");
    await until(() => shows.objects[0]?.online);
    const { operators, data } = shows.objects[0]!.outs;
    const files = ((await operators!.get()) as { plugin: string; file: string }[]).map(({ plugin }) => plugin);
    expect(await data!.get()).toBe(join(root, "data", "plugins", "show"));
    shows.stop();
    return files;
  };
  let { url } = await start();
  expect((await fetch(`${url}/apps/radio/`)).status).toBe(404);
  expect(await shown()).toEqual(["own"]);
  expect(existsSync(join(root, "plugins/radio/ran"))).toBeFalse();
  expect(log.join()).toContain("bun mixion plugin approve radio");
  await host!.stop();

  approve("radio");
  ({ url } = await start());
  expect(await (await fetch(`${url}/apps/radio/`)).text()).toBe("radio");
  expect(await shown()).toEqual(["own", "radio"]);
  await host!.stop();

  // Operators that come with a later version must be approved too.
  const [radio] = findPlugins(root, () => {}).filter(({ id }) => id === "radio");
  const approvals = new Approvals(join(root, "other"));
  approvals.approve({ ...radio!, operators: undefined } as never);
  expect(approvals.covers(radio!)).toBeFalse();
  approvals.approve(radio!);
  expect(approvals.covers({ ...radio!, controls: "x.ts" })).toBeFalse();
}, 40_000);

test("an administrator approves plugins, and turns them off and on, while everything runs", async () => {
  const manifest = {
    mixion: {
      api: 1,
      title: "Radio",
      web: "./web",
      server: "./index.ts",
      operators: "./ops.ts",
      permissions: { share: ["Lamp"] },
    },
  };
  write("plugins/radio/package.json", manifest);
  write("plugins/radio/index.ts", SERVER);
  write("plugins/radio/web/index.html", "radio");
  write("apps/home/package.json", { mixion: { api: 1, web: "./web" } });
  write("apps/home/web/index.html", "home");
  write("apps/nodes/package.json", { mixion: { api: 1, server: "./index.ts", usesOperators: true } });
  write("apps/nodes/index.ts", `console.log("operators " + process.env.MIXION_OPERATORS); setInterval(() => {}, 1000)`);
  let { url } = await start();
  const { calls } = user.object("host/plugins", "Plugins@1");
  let states: Record<string, { program: string; app: string }> = {};
  user.object("host/host").port("outs.plugins").subscribe((value) => (states = value ?? {}));
  const lamps = user.discover("Lamp@1");
  const status = async () => (await fetch(`${url}/apps/radio/`)).status;
  const apps = async () => (await (await fetch(`${url}/apps.json`)).json()).apps.map(({ id }: { id: string }) => id);
  const operators = () => log.filter((line) => line.startsWith("[nodes] operators")).at(-1);
  await until(() => states.radio?.program === "unapproved" && operators());
  expect(await status()).toBe(404);
  expect(await apps()).toEqual([]);
  expect(operators()).toEndWith("[]");

  const seen = { asksFor: ["share or offer: Lamp"], parts: ["server", "web", "operators"] };
  await expect(calls.turnOn({ plugin: "radio" })).rejects.toThrow("must be approved");
  await expect(calls.approve({ plugin: "radio", ...seen, parts: ["web"] })).rejects.toThrow("has changed");
  // It asks for more than what the administrator has seen.
  write("plugins/radio/package.json", { mixion: { ...manifest.mixion, permissions: { share: ["Lamp", "x.Lock"] } } });
  await expect(calls.approve({ plugin: "radio", ...seen })).rejects.toThrow("has changed");
  expect(await status()).toBe(404);
  write("plugins/radio/package.json", manifest);

  await calls.approve({ plugin: "radio", ...seen });
  await until(() => lamps.objects[0]?.online && states.radio?.program === "running");
  expect(await (await fetch(`${url}/apps/radio/`)).text()).toBe("radio");
  expect(await apps()).toEqual(["radio"]);
  await until(() => operators()!.includes("ops.ts"));
  expect(log).toContain("user approves the plugin radio");

  await calls.turnOff({ plugin: "radio" });
  expect(await status()).toBe(404);
  await until(() => !lamps.objects[0]?.online && states.radio?.program === "off" && operators()!.endsWith("[]"));
  await expect(calls.turnOff({ plugin: "nodes" })).rejects.toThrow("part of MiXion");
  await host!.stop();

  states = {};
  ({ url } = await start());
  await until(() => states.radio?.program === "off" && states.nodes?.program === "running");
  expect(await status()).toBe(404);
  await calls.turnOn({ plugin: "radio" });
  await until(() => lamps.objects[0]?.online);
  expect(await status()).toBe(200);
  await expect(calls.restartAll()).rejects.toThrow("not started in a way");
}, 60_000);

test("plugins are found while everything runs, and only administrators can do something with them", async () => {
  write("plugins/first/package.json", { mixion: { api: 1 } });
  await start();
  const { calls } = user.object("host/plugins", "Plugins@1");
  let ids: string[] = [];
  user.object("host/host").port("outs.about").subscribe((value) => (ids = Object.keys(value ?? {})));
  await until(() => ids.length === 1);
  rmSync(join(root, "plugins/first"), { recursive: true });
  write("plugins/second/package.json", { mixion: { api: 1 } });
  await calls.refresh();
  await until(() => ids.join() === "second");

  const { key } = await user.object("hub/devices", "Devices@1").calls.add({
    uid: "guest",
    name: "Guest",
    permissions: { ...NOTHING, read: ["*"], control: ["*"], create: ["*"], code: true },
  });
  const guest = createHub({ url: server.url, uid: "guest", key, keys: memoryKey() });
  const found = guest.discover("*");
  await until(() => found.objects.some(({ id }) => id === "host/host"));
  expect(found.objects.map(({ id }) => id)).not.toContain("host/plugins");
  const seen = { asksFor: [], parts: [] };
  await expect(guest.object("host/plugins", "Plugins@1").calls.approve({ plugin: "second", ...seen })).rejects.toThrow();
  guest.close();
}, 20_000);

test("the address of the Host leads to the page around the apps, which others cannot put in a frame", async () => {
  write("apps/home/package.json", { mixion: { api: 1, web: "./web" } });
  write("apps/home/web/index.html", "home");
  write("apps/other/package.json", { mixion: { api: 1, title: "Other", web: "./web" } });
  write("apps/other/web/index.html", "other");
  const { url } = await start();
  const response = await fetch(url);
  expect(response.url).toBe(`${url}/apps/home/`);
  expect(await response.text()).toBe("home");
  expect(response.headers.get("content-security-policy")).toBe("frame-ancestors 'self'");
  const apps = async () => await (await fetch(`${url}/apps.json`)).json();
  const before = await apps();
  expect(before.apps).toEqual([{ id: "other", title: "Other", icon: "", version: expect.any(Number) }]);
  // It was built again, so pages that are open must load it again.
  utimesSync(join(root, "apps/home/web/index.html"), new Date(), new Date(Date.now() + 5000));
  const after = await apps();
  expect(after.version).not.toBe(before.version);
  expect(after.apps).toEqual(before.apps);
}, 20_000);

/** A repository with two versions of a plugin, and something newer that has not been released. */
function makeRepository(): { address: string; git: (...args: string[]) => void } {
  const address = join(root, "elsewhere", "mixion-plugin-radio.git");
  const git = (...args: string[]) => {
    const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
    const { exitCode, stderr } = Bun.spawnSync(["git", ...identity, ...args], { cwd: address });
    if (exitCode !== 0) throw new Error(String(stderr));
  };
  const release = (title: string, tag?: string) => {
    write("elsewhere/mixion-plugin-radio.git/package.json", {
      name: "radio",
      scripts: { postinstall: "bun ran.ts" },
      mixion: { api: 1, title, operators: "./index.ts" },
    });
    git("add", ".");
    git("commit", "--quiet", "-m", title);
    if (tag) git("tag", tag);
  };
  mkdirSync(address, { recursive: true });
  git("init", "--quiet", "--initial-branch=main");
  write("elsewhere/mixion-plugin-radio.git/ran.ts", `require("fs").writeFileSync("ran", "")`);
  release("Radio 9", "v0.9.0");
  release("Radio 10", "v0.10.0");
  release("Radio next");
  return { address, git };
}

test("a plugin is installed from another repository, at a fixed version", async () => {
  const { address } = makeRepository();
  const add = (options: { address?: string; name?: string; approve?: () => boolean } = {}) =>
    addPlugin({ root, address, approve: () => true, log: (text) => log.push(text), ...options });
  const inPlugins = () => readdirSync(join(root, "plugins"));
  const titleOf = (id: string) => JSON.parse(readFileSync(join(root, "plugins", id, "package.json"), "utf8")).mixion.title;

  let hadRun = true;
  const refuse = () => {
    hadRun = readdirSync(join(root, "plugins", ".radio")).some((file) => ["ran", "node_modules"].includes(file));
    return false;
  };
  expect(await add({ approve: refuse })).toBeNull();
  expect(hadRun).toBeFalse();
  expect(inPlugins()).toEqual([]);

  expect(await add()).toMatchObject({ id: "radio", title: "Radio 10", isOwn: false });
  expect(inPlugins()).toEqual(["radio"]);
  expect(findPlugins(root, (text) => log.push(text)).map(({ title }) => title)).toEqual(["Radio 10"]);
  expect(add()).rejects.toThrow("already a folder plugins/radio");

  await add({ address: `${address}#v0.9.0`, name: "old" });
  expect(titleOf("old")).toBe("Radio 9");
  await add({ address: `${address}#main`, name: "next" });
  expect(titleOf("next")).toBe("Radio next");

  expect(await add({ address: `${address}#v7`, name: "x" }).catch(String)).toContain('no version "v7"');
  expect(await add({ address: `${address}#--help`, name: "x" }).catch(String)).toContain('no version "--help"');
  expect(await add({ address: "--upload-pack=x", name: "x" }).catch(String)).toContain("git clone failed");
  expect(await add({ name: "../up" }).catch(String)).toContain("cannot be the name");
  expect(inPlugins().sort()).toEqual(["next", "old", "radio"]);
}, 60_000);

test("the look of a plugin's nodes is made for browsers when it has been approved", async () => {
  const mixion = { api: 1, title: "Radio", operators: "./ops.ts", controls: "./controls/index.ts" };
  write("plugins/radio/package.json", { mixion });
  write("plugins/radio/ops.ts", "export default [];");
  write("plugins/radio/controls/size.ts", "export const height: number = 120;");
  write(
    "plugins/radio/controls/index.ts",
    `import { height } from "./size"; export default { "radio.Dial@1": { body: { height, show() {} } } };`,
  );
  const { url } = await start();
  const { calls } = user.object("host/plugins", "Plugins@1");
  let state = "";
  user.object("host/host").port("outs.plugins").subscribe((value) => (state = value?.radio?.program));
  await until(() => state === "unapproved");
  const list = async () => (await (await fetch(`${url}/controls.json`)).json()) as { id: string; title: string; address: string }[];
  expect(await list()).toEqual([]);
  expect((await fetch(`${url}/plugins/radio/controls.js`)).status).toBe(404);
  // Whoever has only seen the operators has not approved this.
  await expect(calls.approve({ plugin: "radio", asksFor: [], parts: ["operators"] })).rejects.toThrow("has changed");
  await calls.approve({ plugin: "radio", asksFor: [], parts: ["operators", "controls"] });

  const [first] = await list();
  expect(first).toMatchObject({ id: "radio", title: "Radio" });
  const answer = await fetch(url + first!.address);
  expect(answer.headers.get("content-type")).toContain("text/javascript");
  const code = await answer.text();
  expect(code).not.toContain("./size"); // One file with everything.
  write("made.mjs", code);
  const { default: controls } = await import(join(root, "made.mjs"));
  expect(controls["radio.Dial@1"].body.height).toBe(120);

  // A change gives another address. One that cannot be used is told.
  await Bun.sleep(20);
  write("plugins/radio/controls/index.ts", `import "./missing";`);
  const [second] = await list();
  expect(second!.address).not.toBe(first!.address);
  expect((await fetch(url + second!.address)).status).toBe(500);
  expect(log.join("\n")).toContain("The controls of Radio cannot be used");
  await calls.turnOff({ plugin: "radio" });
  expect(await list()).toEqual([]);
});

test("a program gets its settings when they have been filled in, and secrets are never shown again", async () => {
  const SECRET = "a-long-secret-token";
  const settings = {
    url: { type: "string", label: "Address" },
    token: { type: "string", secret: true },
    every: { type: "integer", min: 1, default: 60 },
  };
  const mixion = { api: 1, title: "House", server: "./index.ts", permissions: { share: [] }, settings };
  write("plugins/house/package.json", { mixion });
  write(
    "plugins/house/index.ts",
    `require("fs").appendFileSync("got", process.env.MIXION_SETTINGS + "\\n"); setInterval(() => {}, 1000)`,
  );
  const got = () => {
    const file = join(root, "plugins/house/got");
    if (!existsSync(file)) return [];
    const lines = readFileSync(file, "utf8").split("\n").slice(0, -1); // Only those that are complete.
    return lines.map((line) => JSON.parse(line));
  };
  await start();
  const { calls, outs } = user.object("host/plugins", "Plugins@1");
  let state = "";
  user.object("host/host").port("outs.plugins").subscribe((value) => (state = value?.house?.program));
  const everything: string[] = [];
  let shown: any;
  outs.settings.subscribe((value) => {
    shown = value?.house;
    everything.push(JSON.stringify(value));
  });
  await until(() => state === "unapproved" && shown);
  const values = { url: "http://house", token: SECRET };
  await expect(calls.configure({ plugin: "house", values })).rejects.toThrow("must be approved");

  await calls.approve({ plugin: "house", asksFor: [], parts: ["server"] });
  await until(() => state === "unconfigured");
  expect(shown).toMatchObject({ values: { every: 60 }, secrets: ["token"], stored: [], missing: ["url", "token"] });
  await expect(calls.configure({ plugin: "house", values: { ...values, every: 0 } })).rejects.toThrow("every");
  await expect(calls.configure({ plugin: "house", values: { ...values, other: 1 } })).rejects.toThrow("other");
  expect(shown.missing).toHaveLength(2); // nothing of it was stored
  expect(got()).toEqual([]);

  await calls.configure({ plugin: "house", values });
  await until(() => state === "running" && got().length === 1);
  expect(got()).toEqual([{ ...values, every: 60 }]);
  await until(() => shown.stored.length === 1);
  expect(shown).toMatchObject({ values: { url: "http://house", every: 60 }, stored: ["token"], missing: [] });

  // What is not mentioned is kept, and the program restarts.
  await calls.configure({ plugin: "house", values: { every: 5 } });
  await until(() => got().length === 2);
  expect(got()[1]).toEqual({ ...values, every: 5 });
  await calls.configure({ plugin: "house", values: {}, clear: ["every"] });
  await until(() => got().length === 3);
  expect(got()[2]).toEqual({ ...values, every: 60 });
  await host!.stop();

  // They are there after a restart. A later version forgets to say that the token is secret.
  const later = { ...settings, token: "string" };
  write("plugins/house/package.json", { mixion: { ...mixion, settings: later } });
  state = "";
  await start();
  await until(() => state === "unconfigured");
  expect(got()).toHaveLength(3);
  write("plugins/house/package.json", { mixion });
  await calls.refresh();
  await until(() => state === "running" && got().length === 4);
  expect(got()[3]).toEqual({ ...values, every: 60 });

  // Without a setting that it needs, it stops.
  await calls.configure({ plugin: "house", values: {}, clear: ["token"] });
  await until(() => state === "unconfigured" && shown.missing.join() === "token");
  expect(everything.join()).not.toContain(SECRET);
  expect(log.join()).not.toContain(SECRET);
  expect(log).toContain("user changes the settings of the plugin house");
}, 40_000);

test("a plugin finds values for its settings, but only after it has been approved", async () => {
  const settings = {
    model: "string",
    program: { type: "string", default: "run" },
    size: { type: "integer", default: 1 },
    folders: { type: "list", items: "string", default: [] },
  };
  const mixion = { api: 1, title: "Models", server: "./index.ts", detect: "./detect.ts", settings };
  write("plugins/models/package.json", { mixion });
  write(
    "plugins/models/index.ts",
    `require("fs").appendFileSync("got", process.env.MIXION_SETTINGS + "\\n"); setInterval(() => {}, 1000)`,
  );
  // Finds one model in each folder, and one that may not work.
  write(
    "plugins/models/detect.ts",
    `import { appendFileSync } from "node:fs";
    export default async ({ folders, size }) => {
      appendFileSync("looked", "x");
      console.log("looking");
      if (size === 13) throw new Error("no luck today");
      return {
        model: [...folders.map((value) => ({ value, detail: "good" })), { value: "odd", label: "Odd", warning: "Too odd" }],
        program: [{ value: "run" }],
        size: [{ value: 7 }],
      };
    };`,
  );
  const linesIn = (name: string) => {
    const file = join(root, "plugins/models", name);
    return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
  };
  await start();
  const { calls, outs } = user.object("host/plugins", "Plugins@1");
  let state = "";
  let shown: any;
  user.object("host/host").port("outs.plugins").subscribe((value) => (state = value?.models?.program));
  outs.settings.subscribe((value) => (shown = value?.models));
  await until(() => state === "unapproved" && shown);
  expect(shown).toMatchObject({ canDetect: true, choices: {} });
  await expect(calls.detect({ plugin: "models" })).rejects.toThrow("must be approved");

  // It looks by itself. What may not work is not filled in, and neither is what is the default.
  await calls.approve({ plugin: "models", asksFor: [], parts: ["server"] });
  await until(() => shown.choices.model && !shown.isDetecting);
  expect(shown.choices.model).toEqual([{ value: "odd", label: "Odd", detail: "", warning: "Too odd" }]);
  expect(shown).toMatchObject({ values: { program: "run", size: 7 }, missing: ["model"], problem: "" });
  expect(state).toBe("unconfigured");
  expect(log).toContain("[models] looking");

  // It looks again when the settings have changed. With one choice, the program starts.
  await calls.configure({ plugin: "models", values: { folders: ["a"], size: 2 } });
  await until(() => state === "running" && linesIn("got").length === 1);
  expect(JSON.parse(linesIn("got")[0]!)).toEqual({ model: "a", program: "run", size: 2, folders: ["a"] });

  // What has been filled in is never changed.
  await calls.configure({ plugin: "models", values: { folders: ["b", "c"] } });
  await until(() => shown.choices.model.length === 3 && !shown.isDetecting);
  expect(shown.values).toMatchObject({ model: "a", size: 2 });

  // A failure is told, and the program goes on.
  await calls.configure({ plugin: "models", values: { size: 13 } });
  await until(() => shown.problem === "no luck today");
  expect(shown).toMatchObject({ choices: {}, isDetecting: false });
  expect(state).toBe("running");

  // After a restart, it only looks when somebody asks, since nothing is missing.
  await calls.configure({ plugin: "models", values: { size: 2 } });
  await until(() => shown.choices.model);
  const before = linesIn("looked")[0]!.length;
  await host!.stop();
  state = "";
  await start();
  await until(() => state === "running" && shown && !shown.choices.model);
  await calls.detect({ plugin: "models" });
  await until(() => shown.choices.model?.length === 3);
  expect(linesIn("looked")[0]).toHaveLength(before + 1);
  await calls.turnOff({ plugin: "models" });
  await until(() => !shown.choices.model);
  await expect(calls.detect({ plugin: "models" })).rejects.toThrow("turned on");
}, 40_000);

test("looking for values ends if it takes too long, and mistakes in what it returns are told", async () => {
  const settings = parseSettings({ url: "string", size: "integer", token: { type: "string", secret: true } });
  const run = (code: string, longestMs?: number) => {
    write("plugins/slow/detect.ts", code);
    const folder = join(root, "plugins/slow");
    return startDetect({ folder, detect: join(folder, "detect.ts"), settings }, {}, () => {}, longestMs).found;
  };
  await expect(run("export default () => new Promise(() => setInterval(() => {}, 1000));", 1500)).rejects.toThrow("1.5 seconds");
  await expect(run("export const other = 1;")).rejects.toThrow("export default");
  await expect(run("process.exit(4);")).rejects.toThrow("code 4");
  expect(await run("export default () => ({ url: [{ value: 'http://house' }] });")).toEqual({
    url: [{ value: "http://house", label: "http://house", detail: "", warning: "" }],
  });

  const read = (found: unknown) => () => readFound(found, settings);
  expect(read(undefined)).toThrow("must return an object");
  expect(read({ other: [] })).toThrow('no setting "other"');
  expect(read({ constructor: [] })).toThrow("no setting");
  expect(read({ token: [{ value: "x" }] })).toThrow("secret");
  expect(read({ size: 5 })).toThrow("must be a list");
  expect(read({ size: [{ value: "large" }] })).toThrow("size");
  expect(readFound({ size: Array.from({ length: 500 }, (_, value) => ({ value })) }, settings).size).toHaveLength(100);
}, 20_000);

test("entries in a setting can each have a secret", () => {
  const items = { type: "struct", fields: { name: "string", key: { type: "string", secret: true } } };
  const settings = parseSettings({ servers: { type: "map", items } });
  expect(settings.servers!.secretFields).toEqual(["key"]);
  const plugin = { id: "models", settings };
  const store = new SettingsStore(root);
  const entriesOf = () => store.valuesFor(plugin).servers;
  const choice = (id: string, warning = "") => ({ value: { [id]: { name: id } }, label: id, detail: "", warning });

  // All that were found are used, except those that may not work.
  expect(store.missingFor(plugin)).toEqual(["servers"]);
  const found = { servers: [choice("a"), choice("b"), choice("c", "It needs a key")] };
  expect(store.fillIn(plugin, found)).toBeTrue();
  expect(entriesOf()).toEqual({ a: { name: "a", key: "" }, b: { name: "b", key: "" } });

  store.change(plugin, { servers: { a: { name: "A", key: "first" }, b: { name: "B", key: "second" } } }, []);
  const shown = store.describe(plugin);
  expect(shown).toMatchObject({
    values: { servers: { a: { name: "A" }, b: { name: "B" } } },
    secrets: ["servers.key"],
    stored: ["servers.a.key", "servers.b.key"],
    missing: [],
  });
  expect(JSON.stringify(shown)).not.toMatch(/first|second/);

  // One that is not mentioned is kept, and goes with its entry.
  store.change(plugin, { servers: { a: { name: "New name" } } }, []);
  expect(entriesOf()).toEqual({ a: { name: "New name", key: "first" } });
  store.change(plugin, { servers: { a: { name: "A" }, b: { name: "B" } } }, []);
  expect(entriesOf()).toEqual({ a: { name: "A", key: "first" }, b: { name: "B", key: "" } });
  store.change(plugin, {}, ["servers.a.key"]);
  expect(entriesOf()).toMatchObject({ a: { name: "A", key: "" } });

  const change = (servers: Json, clear: string[] = []) => () => store.change(plugin, { servers }, clear);
  expect(change({ "a.b": { name: "x" } })).toThrow("letters");
  expect(change({ a: { name: 5 } })).toThrow("servers.a.name");
  expect(change({}, ["servers.a.name"])).toThrow("no setting");

  // Somebody who has removed them all does not want them back.
  store.change(plugin, { servers: { a: { name: "A", key: "third" } } }, []);
  store.change(plugin, { servers: {} }, []);
  expect(store.missingFor(plugin)).toEqual(["servers"]);
  expect(store.fillIn(plugin, found)).toBeFalse();
  expect(readFileSync(join(root, "settings.json"), "utf8")).not.toContain("third");
});

test("settings that cannot be used are reported", () => {
  const read = (settings: unknown) => () => parseSettings(settings);
  expect(parseSettings({ url: "string" })).toEqual({ url: { type: { type: "string" }, isSecret: false } });
  expect(read({ key: { type: "string", secert: true } })).toThrow("secert");
  expect(read({ key: { type: "integer", secret: true } })).toThrow("must be a string");
  const entries = (key: object) => ({ servers: { type: "map", items: { type: "struct", fields: { key } } } });
  expect(read(entries({ type: "integer", secret: true }))).toThrow("must have a string");
  expect(read(entries({ type: "string", secret: 1 }))).toThrow("secret");
  expect(read({ sound: "audio" })).toThrow("values");
  expect(read({ what: "strin" })).toThrow("not valid");
  expect(read({ "a b": "string" })).toThrow("name");
});

test("a plugin with mistakes is reported, and the others are used", () => {
  write("plugins/ok/package.json", { mixion: { api: 1, web: "./web" } });
  write("plugins/future/package.json", { mixion: { api: 2 } });
  write("plugins/outside/package.json", { mixion: { api: 1, server: "../ok/index.ts" } });
  write("plugins/settings/package.json", { mixion: { api: 1, settings: { url: "string" } } });
  write("plugins/detect/package.json", { mixion: { api: 1, server: "./index.ts", detect: "./detect.ts" } });
  write("plugins/picture/package.json", { mixion: { api: 1, icon: "../../secret.svg" } });
  write("plugins/broken/package.json", "{");
  write("plugins/Wrong Name/package.json", { mixion: { api: 1 } });
  write("plugins/other/package.json", { name: "not a plugin" });
  write("apps/ok/package.json", { mixion: { api: 1 } });
  const problems: string[] = [];
  const plugins = findPlugins(root, (text) => problems.push(text));
  expect(plugins.map(({ id }) => id)).toEqual(["ok"]);
  expect(problems).toHaveLength(8);
});

test("a connector that comes with MiXion does nothing until somebody has approved it", async () => {
  write("connectors/power/package.json", { mixion: { api: 1, title: "Power", server: "./index.ts" } });
  write("connectors/power/index.ts", `console.log("running"); setInterval(() => {}, 1000)`);
  await start();
  expect(log.join("\n")).toContain("Power has not been approved");
  await host!.stop();
  approve("power");
  await start();
  await until(() => log.includes("[power] running"));
});

test("a plugin tells what it is, and its icon is shown when it has been approved", async () => {
  const manifest = {
    version: "1.2.0",
    description: "Plays \u001b  music",
    author: "Ann <ann@example.com> (https://example.com)",
    license: "MIT",
    homepage: "javascript:alert(1)",
    repository: { type: "git", url: "git+https://example.com/radio.git" },
    mixion: { api: 1, title: "Radio", icon: "./icon.svg", server: "./index.ts", permissions: { share: ["Lamp"] } },
  };
  write("plugins/radio/package.json", manifest);
  write("plugins/radio/icon.svg", "<svg/>");
  write("operators/own/package.json", { mixion: { api: 1, operators: "./index.ts", icon: "./missing.png" } });
  const about = async () => {
    await until(() => user.status === "online");
    const found = user.discover("mixion.Host");
    await until(() => found.objects[0]?.online);
    found.stop();
    // The object can be online a moment before its first values arrive.
    for (;;) {
      const value = (await user.object("host/host").port("outs.about").get()) as Record<string, any> | null;
      if (value?.radio) return value;
      await Bun.sleep(20);
    }
  };
  const radio = {
    title: "Radio",
    description: "Plays music",
    version: "1.2.0",
    author: "Ann",
    license: "MIT",
    homepage: "",
    repository: "https://example.com/radio",
    icon: "",
    isOwn: false,
    parts: ["server"],
    asksFor: ["share or offer: Lamp"],
  };
  let { url } = await start();
  expect((await about()).radio).toEqual(radio);
  expect((await about()).own).toMatchObject({ title: "own", icon: "", isOwn: true, parts: ["operators"], asksFor: [] });
  expect((await fetch(`${url}/plugins/radio/icon`)).status).toBe(404);
  await host!.stop();

  write("plugins/radio/index.ts", "setInterval(() => {}, 1000)");
  approve("radio");
  ({ url } = await start());
  expect((await about()).radio).toEqual({ ...radio, icon: "/plugins/radio/icon" });
  const icon = await fetch(`${url}/plugins/radio/icon`);
  expect(icon.headers.get("content-type")).toContain("image/svg+xml");
  expect(icon.headers.get("content-security-policy")).toContain("sandbox");
  expect(await icon.text()).toBe("<svg/>");
  const [plugin] = findPlugins(root, () => {}).filter(({ id }) => id === "radio");
  expect(describePlugin(plugin!).slice(0, 3)).toEqual([
    "Plays music",
    "version 1.2.0, by Ann, licence MIT",
    "https://example.com/radio",
  ]);
}, 40_000);

test("where the source of a plugin is can be written in several ways", () => {
  const address = (repository: unknown) => aboutOf({ repository }).repository;
  expect(address("github:ann/radio")).toBe("https://github.com/ann/radio");
  expect(address("ann/radio")).toBe("https://github.com/ann/radio");
  expect(address({ url: "https://example.com/radio.git" })).toBe("https://example.com/radio");
  for (const other of ["git@example.com:ann/radio.git", "file:///etc", 7, null, undefined]) expect(address(other)).toBe("");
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
