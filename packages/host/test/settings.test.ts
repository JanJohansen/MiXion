// The settings of plugins, and finding values for them (DESIGN 14.2).

import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Json } from "@mixion/core";
import { readFound, startDetect } from "../src/detect";
import { parseSettings, SettingsStore } from "../src/settings";
import { cleanUp, host, log, prepare, root, start, until, user, write } from "./setup";

beforeEach(prepare);
afterEach(cleanUp);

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
    return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : []; // It can be empty for a moment.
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
