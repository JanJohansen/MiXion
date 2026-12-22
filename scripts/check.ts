// Runs all checks at the same time: bun run check. It shows only what went wrong, and a summary.
//
//   bun run check --changed             only what can be affected by what is not committed
//   bun run check --changed=<commit>    the same, for everything after a commit

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { affectedBy, changedFiles, workspacesIn } from "./affected";

const ROOT = resolve(import.meta.dir, "..");

const checks: Record<string, string[]> = {
  boundaries: ["run", "check:boundaries"],
  terms: ["run", "check:terms"],
  types: ["run", "check:types"],
  vue: ["run", "check:vue"],
  tests: ["run", "check:tests"],
};

const [option, ...others] = process.argv.slice(2);
const [, since = "HEAD"] = /^--changed(?:=(.+))?$/.exec(option ?? "--changed") ?? [];
if (others.length > 0 || (option && !/^--changed(=.+)?$/.test(option))) {
  console.error("Usage: bun run check [--changed[=<commit>]]");
  process.exit(2);
}
if (option) onlyChanged(since);

function onlyChanged(since: string): void {
  const workspaces = workspacesIn(ROOT);
  const { tests, leftOut, pages, isCode } = affectedBy(changedFiles(ROOT, since), workspaces);
  if (!isCode) {
    console.log(`No code has changed since ${since}, so only the terms are checked`);
    for (const name of Object.keys(checks)) if (name !== "terms") delete checks[name];
    return;
  }
  console.log(`Tests in: ${tests.join(", ") || "none"}`);
  if (leftOut.length > 0) console.log(`Left out: ${leftOut.join(", ")}${pages.length === 0 ? ", and Vue" : ""}`);
  if (tests.length === 0) delete checks.tests;
  else checks.tests!.push(...tests.map((folder) => `./${folder}`));
  if (pages.length === 0) delete checks.vue;
  else if (pages.length < workspaces.filter(({ hasPages }) => hasPages).length) {
    checks.vue = ["run", "--cwd", "scripts/vue-check", "vue-tsc", "-p", projectFor(pages)];
  }
}

/** vue-tsc checks the files of a project, and those that they use. */
function projectFor(pages: string[]): string {
  const folder = join(ROOT, "node_modules", ".cache", "mixion");
  const up = relative(folder, ROOT).replaceAll("\\", "/");
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `tsconfig.vue-${process.pid}.json`);
  writeFileSync(file, JSON.stringify({ extends: `${up}/tsconfig.vue.json`, include: pages.map((page) => `${up}/${page}/**/*`) }));
  process.on("exit", () => rmSync(file, { force: true }));
  return file;
}

const begin = performance.now();
const results = await Promise.all(
  Object.entries(checks).map(async ([name, args]) => {
    const check = Bun.spawn([process.execPath, ...args], { cwd: ROOT, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
    const texts = await Promise.all([new Response(check.stdout).text(), new Response(check.stderr).text()]);
    const isGood = (await check.exited) === 0;
    const output = texts.join("\n");
    const seconds = ((performance.now() - begin) / 1000).toFixed(1);
    const count = /^\s*(\d+) pass$/m.exec(output)?.[1];
    return { isGood, output, line: `${isGood ? "ok    " : "FAILED"} ${name}, ${seconds} s${count ? `, ${count} passed` : ""}` };
  }),
);
for (const { isGood, output } of results) {
  if (!isGood) console.log(output.replace(/^\(pass\).*\r?\n/gm, ""));
}
for (const { line } of results) console.log(line);
process.exit(results.every(({ isGood }) => isGood) ? 0 : 1);
