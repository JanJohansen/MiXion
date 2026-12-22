import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { affectedBy, changedFiles, workspacesIn } from "./affected";

const REPOSITORY = resolve(import.meta.dir, "..");
const workspaces = workspacesIn(REPOSITORY);
const all = [...workspaces.filter(({ hasTests }) => hasTests).map(({ folder }) => folder), "scripts"];
const testsFor = (...files: string[]) => affectedBy(files, workspaces).tests;

test("a change in an app affects only that app", () => {
  const { tests, pages, leftOut } = affectedBy(["apps/home/web/App.vue"], workspaces);
  // The test in scripts/ compiles each component.
  expect(tests).toEqual(["apps/home", "scripts"]);
  expect(pages).toEqual(["apps/home"]);
  expect([...tests, ...leftOut].sort()).toEqual([...all].sort());
});

test("a change in a package affects everything that uses it, also through others", () => {
  expect(testsFor("packages/core/src/standard.ts")).toEqual(all.filter((folder) => !["packages/protocol-tests", "scripts"].includes(folder)));
  expect(testsFor("packages/speech/src/wav.ts")).toEqual(["apps/audio", "connectors/kyutai", "connectors/omnivoice", "connectors/sherpa", "packages/speech"]);
  expect(testsFor("packages/ui/src/text.ts")).toEqual(["apps/audio", "apps/chat", "apps/dashboard", "apps/explorer", "apps/flow", "apps/home", "apps/recorder", "packages/ui"]);
});

test("a package that only tests use affects only those tests", () => {
  expect(testsFor("packages/protocol-tests/cases/x.json")).toEqual(["apps/recorder", "packages/core", "packages/protocol-tests", "packages/sdk"]);
  expect(testsFor("node-types/math/index.ts")).toEqual(["apps/flow", "node-types/math", "scripts"]);
});

test("a test affects only its own folder, but what tests share can be used by others", () => {
  expect(testsFor("packages/core/test/frames.test.ts")).toEqual(["packages/core"]);
  expect(testsFor("packages/speech/test/fake.ts")).toContain("apps/audio");
});

test("files that tests only read are known", () => {
  expect(testsFor("examples/flows/talk-with-an-agent.json")).toEqual(["apps/flow"]);
  expect(testsFor("templates/plugin/server/index.ts")).toEqual(["packages/host", "templates/plugin"]);
});

test.each(["package.json", "bun.lock", "tsconfig.json", "connectors/pi/package.json", "new-folder/x.ts"])("%s affects everything", (file) => {
  const { leftOut, pages } = affectedBy([file], workspaces);
  expect(leftOut).toEqual([]);
  expect(pages).toEqual(workspaces.filter(({ hasPages }) => hasPages).map(({ folder }) => folder));
});

test("texts affect nothing, and scripts only their own tests", () => {
  const texts = ["docs/DESIGN.md", "CLAUDE.md", ".github/workflows/check.yml", "scripts/agentScripts/pi.mjs"];
  expect(affectedBy(texts, workspaces)).toMatchObject({ tests: [], pages: [], isCode: false });
  expect(testsFor("scripts/load-test.ts")).toEqual(["scripts"]);
});

test("each package tells what it uses, or a change would not reach it", () => {
  const missing = new Set<string>();
  for (const { folder, name, uses, usesInTests } of workspaces) {
    const known = [name, ...uses, ...usesInTests];
    const files = readdirSync(join(REPOSITORY, folder), { recursive: true, encoding: "utf8" });
    for (const file of files.filter((file) => /\.(ts|vue)$/.test(file) && !/(^|[\\/])(node_modules|dist)[\\/]/.test(file))) {
      for (const [, used] of readFileSync(join(REPOSITORY, folder, file), "utf8").matchAll(/["'`](@mixion\/[\w-]+)/g)) {
        if (!known.includes(used!)) missing.add(`${folder}/package.json: ${used}`);
      }
    }
  }
  expect([...missing]).toEqual([]);
});

let root: string;
beforeEach(() => void (root = mkdtempSync(join(tmpdir(), "mixion-affected-"))));
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("changed files are those that differ from a commit, also new and removed ones", async () => {
  const git = (...args: string[]) => {
    const names = ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
    expect(Bun.spawnSync(["git", ...names, ...args], { cwd: root }).exitCode).toBe(0);
  };
  const write = (file: string, text: string) => Bun.write(join(root, file), text);
  git("init", "-q");
  await write(".gitignore", "data/");
  for (const file of ["a.ts", "b.ts", "c.ts", "d.ts"]) await write(file, "1");
  git("add", ".");
  git("commit", "-qm", "1");
  await write("a.ts", "2");
  git("commit", "-qam", "2");
  await write("b.ts", "2");
  git("add", ".");
  rmSync(join(root, "c.ts"));
  await write("æ ny.ts", "1");
  await write("data/x.ts", "1");
  expect(changedFiles(root, "HEAD")).toEqual(["b.ts", "c.ts", "æ ny.ts"]);
  expect(changedFiles(root, "HEAD~1")).toEqual(["a.ts", "b.ts", "c.ts", "æ ny.ts"]);
  expect(() => changedFiles(root, "nothing")).toThrow();
});
