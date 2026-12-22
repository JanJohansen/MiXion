// Runs browser tests one after the other, in a new copy of the repository, on a few threads, so that the
// computer can be used meanwhile. What they print is saved, and only what is wrong is shown.
//
//   node scripts/agentScripts/run.mjs talk look voice:chat,flow     some tests, and parts of one
import { execFileSync, spawn } from "node:child_process";
import { createWriteStream, existsSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { here } from "./place.mjs";

const THREADS = Math.min(6, availableParallelism());
const tests = process.argv.slice(2).map((text) => {
  const [name, parts = ""] = text.split(":");
  return { name, parts: parts.split(",").filter(Boolean), file: join(import.meta.dirname, `${name}.mjs`) };
});
const unknown = tests.filter(({ file }) => !existsSync(file));
if (tests.length === 0 || unknown.length > 0) {
  console.log(unknown.length > 0 ? `There is no test ${unknown.map(({ name }) => name).join(", ")}` : "Which tests? See README.md");
  process.exit(2);
}
// Everything that is started from here gets the same limit.
if (process.platform === "win32") {
  execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${process.pid}).ProcessorAffinity = ${2 ** THREADS - 1}`]);
}
execFileSync(process.execPath, [join(import.meta.dirname, "copy.mjs")], { stdio: ["ignore", "ignore", "inherit"] });

for (const { name, parts, file } of tests) {
  const log = `${here}/out-${name}.txt`;
  const begin = Date.now();
  const code = await new Promise((done) => {
    const output = createWriteStream(log);
    const test = spawn(process.execPath, [file, ...parts], { stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [test.stdout, test.stderr]) stream.on("data", (chunk) => output.write(chunk));
    test.on("close", (code) => output.end(() => done(code)));
  });
  // A test can print that something is wrong, and still end as if nothing were.
  const wrong = readFileSync(log, "utf8").split("\n").filter((line) => /^(WRONG|FAILED|Not true)|^page errors: \[.*[^\]\s]/.test(line));
  const isOk = code === 0 && wrong.length === 0;
  if (!isOk) process.exitCode = 1;
  console.log(`${isOk ? "ok    " : "FAILED"} ${name}, ${((Date.now() - begin) / 1000).toFixed(0)} s, ${log}`);
  for (const line of wrong) console.log(`       ${line.slice(0, 300)}`);
}
