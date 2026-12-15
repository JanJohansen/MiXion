// Copies the repository as it is now, also what is not committed, and installs it.
// With a version, such as "node copy.mjs HEAD~3 old", another copy gets that one.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { here } from "./place.mjs";

const repository = resolve(import.meta.dirname, "../..");
const [version, name = "copy"] = process.argv.slice(2);
const to = join(here, name);
const git = (...args) => execFileSync("git", args, { cwd: repository, encoding: "utf8", maxBuffer: 1e8 });
const listed = (folder, ...args) => execFileSync("git", ["ls-files", "-z", ...args], { cwd: folder, encoding: "utf8" }).split("\0").filter(Boolean);

if (!existsSync(join(to, ".git"))) execFileSync("git", ["clone", "--quiet", repository, to]);
execFileSync("git", ["fetch", "--quiet", "origin"], { cwd: to });
execFileSync("git", ["checkout", "--quiet", "--force", "--detach", git("rev-parse", version ?? "HEAD").trim()], { cwd: to });
execFileSync("git", ["clean", "-fdq"], { cwd: to }); // What is ignored, such as node_modules, stays.
if (!version) {
  for (const file of new Set(listed(repository, "-co", "--exclude-standard"))) {
    const from = join(repository, file);
    if (!existsSync(from)) rmSync(join(to, file), { force: true });
    else {
      mkdirSync(dirname(join(to, file)), { recursive: true });
      cpSync(from, join(to, file));
    }
  }
}
execFileSync("bun", ["install"], { cwd: to, stdio: "inherit", shell: process.platform === "win32" });
console.log(`The copy is in ${to}`);
