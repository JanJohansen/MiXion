// Using changes while MiXion runs: bun mixion start --dev (DESIGN 14.2).

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { NOTHING } from "@mixion/core";
import { startHub } from "@mixion/hub";
import { createHub, memoryKey } from "@mixion/sdk";
import { Approvals, findPlugins, startHost } from "../src";
import { effectOf, follow, isUsed } from "../src/follow";

const REPOSITORY = resolve(import.meta.dir, "../../..");

let root: string;
const closing: (() => unknown)[] = [];
beforeEach(() => void (root = mkdtempSync(join(tmpdir(), "mixion-follow-"))));
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
  rmSync(join(root, "node_modules"), { force: true, recursive: false });
  rmSync(root, { recursive: true, force: true });
});

function write(path: string, content: string | object): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), typeof content === "string" ? content : JSON.stringify(content));
}
async function until(condition: () => unknown): Promise<void> {
  const end = Date.now() + 15_000;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error(`Did not happen in time: ${condition}`);
    await Bun.sleep(10);
  }
}

test("only what is affected is built or restarted", () => {
  const plugins = findPlugins(REPOSITORY, () => {}).filter(({ folder }) => !folder.includes("plugins"));
  const effect = (...files: string[]) => {
    const { needsRestart, needsRefresh, programs } = effectOf(files, REPOSITORY, plugins);
    return [needsRestart && "restart", needsRefresh && "refresh", ...programs.sort()].filter(Boolean).join(" ");
  };
  expect(effect("apps/explorer/web/App.vue")).toBe("refresh");
  expect(effect("apps/chat/web/App.vue")).toBe("refresh");
  expect(effect("apps/chat/server/manager.ts")).toBe("chat");
  expect(effect("apps/chat/shared/select.ts")).toBe("refresh chat");
  expect(effect("connectors/seppia/connector.ts")).toBe("refresh seppia");
  expect(effect("packages/ui/src/ValueView.vue")).toBe("refresh");
  // The chat app also has a web app, which could use it.
  expect(effect("packages/agent/src/runner.ts")).toBe("refresh basic chat mcp pi");
  expect(effect("node-types/time/index.ts")).toBe("refresh flow");
  // Pages see by themselves that the look of a node has changed.
  expect(effect("node-types/graph/controls/draw.ts")).toBe("");
  expect(effect("node-types/graph/index.ts")).toBe("refresh flow");
  expect(effect("plugins/new-one/package.json")).toBe("refresh");
  for (const file of ["packages/core/src/standard.ts", "packages/sdk/src/hub.ts", "packages/host/src/cli.ts", "bun.lock"]) {
    expect(effect(file)).toBe("restart");
  }
  expect(effect("docs/DESIGN.md", "apps/chat/test/web.test.ts", "packages/core/test/x.ts", "examples/lamp.ts", "scripts/x.ts")).toBe("");
  expect(isUsed("apps/chat/web/dist/index.html")).toBeFalse();
});

const git = (folder: string, ...args: string[]) => {
  const names = ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
  const { exitCode, stderr } = Bun.spawnSync(["git", ...names, ...args], { cwd: join(root, folder) });
  if (exitCode !== 0) throw new Error(stderr.toString());
};
const commit = (folder = "") => (git(folder, "add", "."), git(folder, "commit", "-qm", "x"));

test("commits are followed, also those of plugins, and saved files are not", async () => {
  write("a.ts", "1");
  write(".gitignore", "plugins/");
  write("plugins/lamp/b.ts", "1");
  write("plugins/empty/c.ts", "1");
  for (const folder of ["", "plugins/lamp"]) {
    git(folder, "init", "-q");
    commit(folder);
  }
  git("plugins/empty", "init", "-q");
  const seen: string[][] = [];
  const log: string[] = [];
  const following = follow({ root, mode: "commits", log: (text) => log.push(text), pauseMs: 20, onChange: async (files) => void seen.push(files.sort()) });
  closing.push(() => following.stop());

  write("a.ts", "2");
  write("æ b.ts", "1");
  write("plugins/lamp/b.ts", "2");
  await Bun.sleep(200);
  expect(seen).toEqual([]);
  commit();
  await until(() => seen.length === 1);
  commit("plugins/lamp");
  await until(() => seen.length === 2);
  expect(seen).toEqual([["a.ts", "æ b.ts"], ["plugins/lamp/b.ts"]]);
  expect(log).toEqual([]);
  expect(() => follow({ root: join(root, "plugins"), mode: "commits", log: () => {}, onChange: async () => {} })).toThrow("not a Git repository");
});

const SERVER = (name: string) => `
  import { createHub } from "@mixion/sdk";
  const hub = createHub({ url: process.env.MIXION_URL, uid: process.env.MIXION_UID, key: process.env.MIXION_KEY });
  await hub.share("Lamp@1", { key: "lamp", name: "${name}" });
`;

test("a saved file is used at once, and the rest goes on", async () => {
  symlinkSync(join(REPOSITORY, "node_modules"), join(root, "node_modules"), "junction");
  for (const id of ["one", "two"]) {
    write(`plugins/${id}/package.json`, {
      name: id,
      scripts: { build: "bun build.ts" },
      mixion: { api: 1, title: id, server: "./server/index.ts", web: "./web/dist", permissions: { share: ["Lamp"] } },
    });
    write(`plugins/${id}/server/index.ts`, SERVER(id));
    write(`plugins/${id}/web/page.txt`, "first");
    write(`plugins/${id}/build.ts`, `await Bun.write("web/dist/index.html", Bun.file("web/page.txt"));`);
  }
  write("packages/core/src/index.ts", "");
  const approvals = new Approvals(join(root, "data"));
  for (const plugin of findPlugins(root, () => {})) approvals.approve(plugin);

  const key = "the key of the Host";
  const permissions = { ...NOTHING, share: ["mixion.Host", "Plugins", "Network"], admin: true };
  const server = startHub({ port: 0, trusted: [{ uid: "host", key, permissions }] });
  closing.push(() => server.stop());
  const user = createHub({ url: server.url, uid: "user", keys: memoryKey(), onWarning: () => {} });
  closing.push(() => user.close());
  await until(() => user.status === "waiting");
  await user.setUp(server.setupCode!);
  const log: string[] = [];
  const host = await startHost({
    root, data: join(root, "data"), hubUrl: server.url, hubKey: key, port: 0, follow: "saves", followMs: 50, log: (text) => log.push(text),
  });
  closing.push(() => host.stop());

  const lamps = user.discover("Lamp@1");
  const names = () => lamps.objects.filter(({ descriptor }) => descriptor.online).map(({ descriptor }) => descriptor.name).sort();
  await until(() => names().join() === "one,two");
  const about: any = user.object("host/host");
  const restarts = async () => Object.values((await about.port("outs.plugins").get()) as Record<string, any>).map((plugin) => plugin.restarts);
  let updated: number | null = null;
  about.port("outs.updated").subscribe((time: number | null) => (updated = time));

  write("plugins/one/server/index.ts", SERVER("better"));
  await until(() => names().join() === "better,two");
  expect(await restarts()).toEqual([1, 0]);
  await until(() => updated !== null);

  // Only a page: no program restarts, and those who have it open are told.
  const before = updated;
  write("plugins/two/web/page.txt", "second");
  await until(() => updated !== before);
  expect(await (await fetch(`${host.url}/apps/two/`)).text()).toBe("second");
  expect(await restarts()).toEqual([1, 0]);

  // What everything uses waits for somebody, and so does everything after it.
  write("packages/core/src/index.ts", "// new");
  await until(() => about.port("outs.needsRestart").get());
  write("plugins/two/server/index.ts", SERVER("later"));
  await Bun.sleep(400);
  expect(names()).toEqual(["better", "two"]);
  expect(log.filter((text) => text.includes("new version"))).toHaveLength(1);
  expect(readFileSync(join(root, "plugins/two/web/dist/index.html"), "utf8")).toBe("second");
}, 30_000);
