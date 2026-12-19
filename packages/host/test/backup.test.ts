// Step 8 of docs/archive/STEPS.md: backup and restore of everything that is stored.

import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { startHub } from "@mixion/hub";
import { createHub, memoryKey } from "@mixion/sdk";
import { backUp, restore } from "../src/backup";

let root: string;
let data: string;
const cleanUps: (() => unknown)[] = [];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mixion-backup-"));
  data = join(root, "data");
});
afterEach(async () => {
  for (const cleanUp of cleanUps.splice(0).reverse()) await cleanUp();
  rmSync(root, { recursive: true, force: true });
});

function write(path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

/** A hub with an administrator and a link, as it is after some use. */
async function startUsedHub(file = join(data, "hub.sqlite")) {
  const server = startHub({ port: 0, file });
  cleanUps.push(() => server.stop());
  const keys = memoryKey();
  const connect = (uid: string) => {
    const hub = createHub({ url: server.url, uid, keys, onWarning: () => {} });
    cleanUps.push(() => hub.close());
    return hub;
  };
  return { server, keys, connect };
}

test("a backup that is made while everything runs can be restored on an empty machine", async () => {
  const { server, keys, connect } = await startUsedHub();
  const user = connect("admin");
  while (user.status !== "waiting") await Bun.sleep(2);
  await user.setUp(server.setupCode!);
  const lamp = await user.share("Lamp@1", { key: "lamp", persist: true });
  await lamp.ins.brightness.set(40);
  await Bun.sleep(1200); // The hub saves values once a second.

  // The Recorder is in the middle of writing.
  mkdirSync(join(data, "plugins/recorder"), { recursive: true });
  const history = new Database(join(data, "plugins/recorder/history.sqlite"), { create: true });
  cleanUps.push(() => history.close());
  history.run("PRAGMA journal_mode = WAL");
  history.run("CREATE TABLE entries (value INTEGER)");
  for (let value = 0; value < 1000; value++) history.run("INSERT INTO entries VALUES (?)", [value]);
  write("data/settings.json", '{"homeassistant":{"secrets":{"token":"abc"}}}');
  write("data/plugins/flow/flows/evening.json", "{}");
  write("plugins/mine/package.json", JSON.stringify({ name: "mine", mixion: { api: 1 } }));

  const folder = join(root, "elsewhere/backup");
  expect(await backUp({ root, data, folder })).toEqual([
    "The code of the plugin mine is not in the backup. Copy plugins/mine yourself",
  ]);
  expect(readdirSync(folder).sort()).toEqual(["backup.json", "data"]);
  expect(readdirSync(join(folder, "data/plugins/recorder"))).toEqual(["history.sqlite"]);

  const machine = join(root, "machine");
  const restored = join(machine, "data");
  expect(await restore({ root: machine, data: restored, folder })).toEqual([
    "The plugin mine must be copied to plugins/mine, since it is in no repository",
  ]);
  expect(readFileSync(join(restored, "settings.json"), "utf8")).toContain("abc");
  expect(existsSync(join(restored, "plugins/flow/flows/evening.json"))).toBe(true);
  const copy = new Database(join(restored, "plugins/recorder/history.sqlite"));
  expect(copy.query("SELECT COUNT(*) AS count FROM entries").get()).toEqual({ count: 1000 });
  copy.close();

  const again = startHub({ port: 0, file: join(restored, "hub.sqlite") });
  cleanUps.push(() => again.stop());
  expect(again.setupCode).toBeNull(); // It still has its administrator.
  const other = createHub({ url: again.url, uid: "admin", keys });
  cleanUps.push(() => other.close());
  const found = other.discover("Lamp");
  await found.ready;
  expect(found.objects.map(({ id, online }) => [id, online])).toEqual([["admin/lamp", false]]);
  expect(await (await other.share("Lamp@1", { key: "lamp", persist: true })).ins.brightness.value).toBe(40);
});

test("nothing is overwritten, and something that is not a backup is refused", async () => {
  const { server } = await startUsedHub();
  const folder = join(root, "backup");
  await backUp({ root, data, folder });
  expect(backUp({ root, data, folder })).rejects.toThrow("exists already");
  expect(backUp({ root, data, folder: join(data, "backup") })).rejects.toThrow("must not be in the data folder");
  expect(backUp({ root, data: join(root, "nothing"), folder: join(root, "b") })).rejects.toThrow("nothing to back up");

  expect(restore({ root, data, folder })).rejects.toThrow("is not empty");
  expect(restore({ root, data, folder, replace: true, ports: [server.port] })).rejects.toThrow("Stop it first");
  expect(restore({ root, data: join(root, "new"), folder: data })).rejects.toThrow("not a backup");
  await server.stop();
  write("data/mark", "old");
  const notes = await restore({ root, data, folder, replace: true, ports: [server.port] });
  expect(notes[0]).toContain("data-before-");
  expect(existsSync(join(data, "mark"))).toBe(false);
  expect(readFileSync(join(notes[0]!.replace("What was there before is in ", ""), "mark"), "utf8")).toBe("old");

  cpSync(folder, join(root, "newer"), { recursive: true });
  write("newer/backup.json", JSON.stringify({ format: 99, plugins: [] }));
  expect(restore({ root, data: join(root, "new"), folder: join(root, "newer") })).rejects.toThrow("newer version");
});
