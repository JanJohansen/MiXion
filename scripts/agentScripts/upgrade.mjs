// Data from the version before the refactoring of 2026-12-22, converted with `bun mixion convert` and then used in
// the version that is here. First: node copy.mjs 7b7407f old
//
// With `node upgrade.mjs between`, the data is first converted and used by the version just before sessions and
// harnesses were divided, as at home. First: node copy.mjs 72d5a0f between
import { execSync, spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { chromium } from "playwright-core";
import { here, root } from "./place.mjs";
import { makeOldData, oldData, oldFacts } from "./old-data.mjs";
import { pretendModel } from "./pretend-model.mjs";

const [MCP, PROVIDER, HOST, HUB] = [7496, 7497, 7498, 7499];
const env = { ...process.env, MIXION_KEYS: `${oldData}-keys` };
const ok = (...texts) => console.log("ok  ", ...texts);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const errors = [];
let mixion, browser, page, model;
const kill = (child) => {
  try {
    execSync(process.platform === "win32" ? `taskkill /PID ${child.pid} /T /F` : `kill ${child.pid}`, { stdio: "ignore" });
  } catch {}
};
/** What a command printed, and how it ended. */
const run = (args, more = {}, cwd = root) =>
  new Promise((done) => {
    const child = spawn("bun", args, { cwd, env: { ...env, ...more } });
    let text = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (text += chunk));
    child.on("close", (code) => done({ code, text }));
  });
const START = ["mixion", "start", "--port", String(HOST), "--hub-port", String(HUB), "--data", oldData];
const start = async (cwd = root) => {
  mixion = spawn("bun", [...START, "--setup"], { cwd, env });
  mixion.text = "";
  for (const stream of [mixion.stdout, mixion.stderr]) stream.on("data", (chunk) => (mixion.text += chunk));
  while (!mixion.text.includes("Open http")) {
    if (mixion.exitCode !== null) throw new Error(`MiXion has stopped: ${mixion.text}`);
    await sleep(100);
  }
};

const CONVERT = ["mixion", "convert", "--data", oldData, "--port", String(HOST), "--hub-port", String(HUB)];
/** Converts the data folder, and returns where the one from before is. */
const convert = async (cwd) => {
  const converted = await run(CONVERT, {}, cwd);
  if (converted.code !== 0) throw new Error(converted.text);
  ok("converted:", converted.text.split("\n").slice(1).filter(Boolean).join(" / "));
  return /data folder from before is in (.+)\. Remove/.exec(converted.text)?.[1];
};
const olds = [];

try {
  await makeOldData();
  if (process.argv.includes("between")) {
    const between = `${here}/between`;
    if (!existsSync(`${between}/package.json`)) throw new Error("There is no copy of the version between. Run: node copy.mjs 72d5a0f between");
    olds.push(await convert(between));
    model = pretendModel(PROVIDER);
    await start(between);
    await sleep(9000); // The plugins start, and the hub writes what they have changed.
    kill(mixion);
    model.close();
    await sleep(1000);
    ok("the version between has used the data");
  }
  const refused = await run(START);
  if (refused.code === 0 || !refused.text.includes("bun mixion convert")) throw new Error(`It was not refused: ${refused.text}`);
  ok("data from before is refused:", refused.text.split("\n").find((line) => line.includes("bun mixion convert")).trim());
  olds.push(await convert(root));

  model = pretendModel(PROVIDER);
  await start();
  const facts = JSON.parse(readFileSync(oldFacts, "utf8"));
  const used = await run(["scripts/agentScripts/upgrade.ts"], { MIXION_URL: `ws://127.0.0.1:${HUB}`, MCP_PORT: String(MCP), FACTS: JSON.stringify(facts) });
  console.log(used.text.trim());
  if (used.code !== 0) process.exitCode = 1;

  // --- The pages, as somebody at home sees them afterwards ---
  browser = await chromium.launch({ channel: "msedge" });
  page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => errors.push(error.stack));
  const base = `http://localhost:${HOST}`;
  await page.goto(base);
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(mixion.text)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await sleep(1500);
  const open = async (name, address, wait) => {
    await page.goto(`${base}${address}`);
    await wait();
    await sleep(1000);
    await page.screenshot({ path: `${here}/upgrade-${name}.png` });
    return (await page.locator("body").innerText()).replace(/\s+/g, " ");
  };
  const see = (text) => () => page.getByText(text).first().waitFor();
  await open("session", `/apps/chat/#/session/${/^session: (\S+)/m.exec(used.text)[1]}`, see("I remember 2 questions"));
  ok("Chat shows the new session");
  await open("dashboard", `/apps/dashboard/#/${facts.dashboard}`, see("Old lamp"));
  ok("the dashboard is shown");
  await open("flow", `/apps/flow/#/${facts.flow}`, () => page.locator('[data-node="isWorkerFailed"]').waitFor());
  ok("the flow is shown");
  ok("log:", mixion.text.split("\n").slice(8).filter(Boolean).join(" / "));
  for (const old of olds) if (old) rmSync(old, { recursive: true, force: true });
} catch (error) {
  process.exitCode = 1;
  console.log("FAILED", error.message, mixion?.text.slice(-1800));
  await page?.screenshot({ path: `${here}/failed.png` });
} finally {
  console.log("page errors:", errors);
  await browser?.close();
  if (mixion) kill(mixion);
  model?.close();
  process.exit();
}
