// Plugins from other repositories (DESIGN 14.3).

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { addPlugin, findPlugins } from "../src";
import { cleanUp, log, prepare, root, write } from "./setup";

beforeEach(prepare);
afterEach(cleanUp);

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
      mixion: { api: 1, title, nodeTypes: "./index.ts" },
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
