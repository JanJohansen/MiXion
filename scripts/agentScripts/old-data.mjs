// Runs old-data.ts in the copy of the version before the refactoring, and keeps the data folder that it makes in
// `old-data` beside the copies. First: node copy.mjs 7b7407f old
import { execSync, spawn } from "node:child_process";
import { cpSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { pretendModel } from "./pretend-model.mjs";
import { here } from "./place.mjs";

const OLD = `${here}/old`;
/** MiXion, its hub, the pretended model provider and MCP. FIRST_PORT lets it run beside another test. */
const first = Number(process.env.FIRST_PORT ?? 7496);
const [MCP, PROVIDER, HOST, HUB] = [first, first + 1, first + 2, first + 3];
/** The data folder, and what was made in it. */
export const oldData = `${here}/old-data`;
export const oldFacts = `${here}/old-data.json`;
const kill = (child) => {
  try {
    execSync(process.platform === "win32" ? `taskkill /PID ${child.pid} /T /F` : `kill ${child.pid}`, { stdio: "ignore" });
  } catch {}
};

export async function makeOldData() {
  if (!existsSync(`${OLD}/package.json`)) throw new Error("There is no copy of the old version. Run: node copy.mjs 7b7407f old");
  rmSync(oldData, { recursive: true, force: true });
  cpSync(join(import.meta.dirname, "old-data.ts"), `${OLD}/scripts/agentScripts/old-data.ts`);
  const server = pretendModel(PROVIDER);
  const env = { ...process.env, MIXION_KEYS: `${oldData}-keys` };
  const old = spawn("bun", ["mixion", "start", "--port", String(HOST), "--hub-port", String(HUB), "--data", oldData], { cwd: OLD, env });
  let out = "";
  for (const stream of [old.stdout, old.stderr]) stream.on("data", (text) => (out += text));
  try {
    while (!out.includes("Open http")) {
      if (old.exitCode !== null) throw new Error(`The old version has stopped: ${out}`);
      await new Promise((done) => setTimeout(done, 100));
    }
    const maker = spawn("bun", ["scripts/agentScripts/old-data.ts"], {
      cwd: OLD,
      env: { ...env, MIXION_URL: `ws://127.0.0.1:${HUB}`, MODEL: `http://127.0.0.1:${PROVIDER}`, MCP_PORT: String(MCP), SETUP_CODE: /setup code: (\S+)/.exec(out)[1] },
    });
    let told = "";
    for (const stream of [maker.stdout, maker.stderr]) stream.on("data", (text) => (told += text));
    const code = await new Promise((done) => maker.on("close", done));
    if (code !== 0) throw new Error(`${told}\n--- MiXion ---\n${out.slice(-2500)}`);
    console.log(told.split("\n").filter((line) => !line.startsWith("{")).join("\n"));
    writeFileSync(oldFacts, told.split("\n").find((line) => line.startsWith("{")));
  } finally {
    kill(old);
    server.close();
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await makeOldData();
  console.log(`The data folder is ${oldData}`);
  process.exit();
}
