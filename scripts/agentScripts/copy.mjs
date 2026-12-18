// Copies the repository as it is now, also what is not committed, and installs it.
// With a version, such as "node copy.mjs HEAD~3 old", another copy gets that one.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
// Windows may remove old files from the temporary folder. The installation then lacks some, which
// "bun install" does not notice, and a test fails or misses something for no reason that can be seen.
const installed = join(here, `${name}-installed.txt`);
const modules = join(to, "node_modules");
const count = () => readdirSync(modules, { recursive: true }).length;
// More than there were is fine, since Vite saves things there too.
if (existsSync(modules) && (!existsSync(installed) || count() < Number(readFileSync(installed, "utf8")))) {
  console.log("Files are missing, so everything is installed again");
  rmSync(modules, { recursive: true, force: true });
}
execFileSync("bun", ["install"], { cwd: to, stdio: "inherit", shell: process.platform === "win32" });
writeFileSync(installed, String(count()));
console.log(`The copy is in ${to}`);
