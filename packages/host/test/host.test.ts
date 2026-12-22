// Step 4 of docs/archive/STEPS.md: the Host and the plugin format.

import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NOTHING } from "@mixion/core";
import { createHub, memoryKey } from "@mixion/sdk";
import { Approvals, createPlugin, findPlugins } from "../src";
import { aboutOf } from "../src/about";
import { describePlugin } from "../src/approvals";
import { findFile } from "../src/web";
import { approve, cleanUp, host, log, prepare, REPOSITORY, root, server, SERVER, start, until, user, write } from "./setup";

beforeEach(prepare);
afterEach(cleanUp);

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

    const { nodeTypes } = findPlugins(root, () => {})[0]!;
    const { default: nodes } = await import(nodeTypes!);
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
    const clients = user.object("hub/clients", "Clients@1");
    const permissionsOf = async (uid: string) => (await clients.outs.clients.get())![uid]!.permissions;
    expect(await permissionsOf("plugin-lamp")).toEqual({ ...NOTHING, share: ["Lamp"] });

    // What an administrator changes is kept when it starts again.
    const changed = { ...NOTHING, share: ["Lamp"], read: ["Switchable"] };
    await clients.calls.change({ uid: "plugin-lamp", permissions: changed });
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
  const manifest = { scripts: { build: "bun build.ts" }, mixion: { api: 1, web: "./web", nodeTypes: "./ops.ts" } };
  write("plugins/radio/package.json", manifest);
  write("plugins/radio/build.ts", `require("fs").writeFileSync("ran", "")`);
  write("plugins/radio/web/index.html", "radio");
  write("node-types/own/package.json", { mixion: { api: 1, nodeTypes: "./index.ts" } });
  write("apps/show/package.json", { mixion: { api: 1, server: "./index.ts", permissions: { share: ["*"] } } });
  write(
    "apps/show/index.ts",
    `import { createHub } from "@mixion/sdk";
     const hub = createHub({ url: process.env.MIXION_URL, uid: process.env.MIXION_UID, key: process.env.MIXION_KEY });
     const type = await hub.defineType({ name: "x.Show", version: 1, outs: { nodeTypes: "any", data: "string" } });
     const show = await hub.share(type, { key: "show" });
     show.outs.nodeTypes.set(JSON.parse(process.env.MIXION_NODE_TYPES));
     show.outs.data.set(process.env.MIXION_DATA);`,
  );
  const shown = async () => {
    const shows = user.discover("x.Show");
    await until(() => shows.objects[0]?.online);
    const { nodeTypes, data } = shows.objects[0]!.outs;
    const files = ((await nodeTypes!.get()) as { plugin: string; file: string }[]).map(({ plugin }) => plugin);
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

  // Node types that come with a later version must be approved too.
  const [radio] = findPlugins(root, () => {}).filter(({ id }) => id === "radio");
  const approvals = new Approvals(join(root, "other"));
  approvals.approve({ ...radio!, nodeTypes: undefined } as never);
  expect(approvals.covers(radio!)).toBeFalse();
  approvals.approve(radio!);
  expect(approvals.covers({ ...radio!, controls: "x.ts" })).toBeFalse();

  // An approval from before `edit` and `act` existed.
  const { edit, act, ...old } = radio!.permissions;
  writeFileSync(join(root, "other/plugins.json"), JSON.stringify({ radio: { permissions: old, nodeTypes: true, isNew: false } }));
  expect(approvals.covers(radio!)).toBeTrue();
  expect(approvals.covers({ ...radio!, permissions: { ...radio!.permissions, act: ["*"] } })).toBeFalse();
}, 40_000);

test("an administrator approves plugins, and turns them off and on, while everything runs", async () => {
  const manifest = {
    mixion: {
      api: 1,
      title: "Radio",
      web: "./web",
      server: "./index.ts",
      nodeTypes: "./ops.ts",
      permissions: { share: ["Lamp"] },
    },
  };
  write("plugins/radio/package.json", manifest);
  write("plugins/radio/index.ts", SERVER);
  write("plugins/radio/web/index.html", "radio");
  write("apps/home/package.json", { mixion: { api: 1, web: "./web" } });
  write("apps/home/web/index.html", "home");
  write("apps/nodes/package.json", { mixion: { api: 1, server: "./index.ts", usesNodeTypes: true } });
  write("apps/nodes/index.ts", `console.log("nodeTypes " + process.env.MIXION_NODE_TYPES); setInterval(() => {}, 1000)`);
  let { url } = await start();
  const { calls } = user.object("host/plugins", "Plugins@1");
  let states: Record<string, { program: string; app: string }> = {};
  user.object("host/host").port("outs.plugins").subscribe((value) => (states = value ?? {}));
  const lamps = user.discover("Lamp@1");
  const status = async () => (await fetch(`${url}/apps/radio/`)).status;
  const apps = async () => (await (await fetch(`${url}/apps.json`)).json()).apps.map(({ id }: { id: string }) => id);
  const nodeTypes = () => log.filter((line) => line.startsWith("[nodes] nodeTypes")).at(-1);
  await until(() => states.radio?.program === "unapproved" && nodeTypes());
  expect(await status()).toBe(404);
  expect(await apps()).toEqual([]);
  expect(nodeTypes()).toEndWith("[]");

  const seen = { asksFor: ["share or offer: Lamp"], parts: ["server", "web", "nodeTypes"] };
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
  await until(() => nodeTypes()!.includes("ops.ts"));
  expect(log).toContain("user approves the plugin radio");

  await calls.turnOff({ plugin: "radio" });
  expect(await status()).toBe(404);
  await until(() => !lamps.objects[0]?.online && states.radio?.program === "off" && nodeTypes()!.endsWith("[]"));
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

  const { key } = await user.object("hub/clients", "Clients@1").calls.add({
    uid: "guest",
    name: "Guest",
    permissions: { ...NOTHING, read: ["*"], use: ["*"], create: ["*"], code: true },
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

test("the look of a plugin's nodes is made for browsers when it has been approved", async () => {
  const mixion = { api: 1, title: "Radio", nodeTypes: "./ops.ts", controls: "./controls/index.ts" };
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
  // Whoever has only seen the node types has not approved this.
  await expect(calls.approve({ plugin: "radio", asksFor: [], parts: ["nodeTypes"] })).rejects.toThrow("has changed");
  await calls.approve({ plugin: "radio", asksFor: [], parts: ["nodeTypes", "controls"] });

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

test("the Host has icons that plugins and pages use by name", async () => {
  write("apps/radio/package.json", { mixion: { api: 1, title: "Radio", icon: "radio", web: "./dist" } });
  write("apps/radio/dist/index.html", "radio");
  const { url } = await start();
  const { apps } = await (await fetch(`${url}/apps.json`)).json();
  expect(apps).toMatchObject([{ id: "radio", icon: "/icons/radio.svg" }]);
  const [outline, filled] = await Promise.all(["radio", "radio-fill"].map(async (name) => (await fetch(`${url}/icons/${name}.svg`)).text()));
  expect(outline).toStartWith("<svg");
  expect(filled).toStartWith("<svg");
  expect(filled).not.toBe(outline);
  const names = await (await fetch(`${url}/icons/names.json`)).json();
  expect(names.timer).toContain("clock");
  for (const name of ["no-such-icon", "..%2f..%2fpackage", "-fill"]) expect((await fetch(`${url}/icons/${name}.svg`)).status).toBe(404);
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
  write("node-types/own/package.json", { mixion: { api: 1, nodeTypes: "./index.ts", icon: "./missing.png" } });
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
  expect((await about()).own).toMatchObject({ title: "own", icon: "", isOwn: true, parts: ["nodeTypes"], asksFor: [] });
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
