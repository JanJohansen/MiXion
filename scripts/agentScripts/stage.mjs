// What the tests with a real model have in common: MiXion in the copy of the repository, with Pi, a
// model server that runs already, and a lamp that is pretended. They never load or stop a model.
// MODEL_URL is the address of the server, and from the start that of Seppia.
import { execSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { chromium } from "playwright-core";
import { here, root } from "./place.mjs";

const MODEL_URL = process.env.MODEL_URL ?? "http://127.0.0.1:8003";
const LONGEST_MS = 240_000;
export const CHAT = "http://localhost:7498/apps/chat/";
export const data = mkdtempSync(`${here}/data-`);
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export let page, lamp, mixion;
const env = { ...process.env, MIXION_KEYS: `${data}/keys` };
const errors = [];
const children = [];
export const run = (...args) => {
  const child = spawn("bun", args, { cwd: root, env: { ...env, MIXION_URL: "ws://127.0.0.1:7499" } });
  children.push(child);
  child.text = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (child.text += chunk));
  return child;
};
const kill = (child) => {
  try {
    execSync(process.platform === "win32" ? `taskkill /PID ${child.pid} /T /F` : `kill ${child.pid}`, { stdio: "ignore" });
  } catch {}
};

await fetch(`${MODEL_URL}/v1/models`).catch(() => {
  console.log(`No model server runs at ${MODEL_URL}`);
  process.exit(1);
});

const start = () => run("mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data);
const isReady = async () => {
  while (!mixion.text.includes("Open http")) {
    if (mixion.exitCode !== null) throw new Error("MiXion has stopped");
    await sleep(100);
  }
};
/** How many messages of each conversation have been printed. */
const shown = new Map();

/** Asks, answers the requests with `say`, and prints what has happened. */
export async function ask(text, say = () => "Yes") {
  console.log(`\n### ${text}`);
  const begin = Date.now();
  await page.getByLabel("Message").fill(text);
  await page.keyboard.press("Enter");
  await sleep(700);
  while (Date.now() - begin < LONGEST_MS) {
    const request = page.locator(".request").first();
    if (await request.count()) {
      const about = (await request.innerText()).replace(/\s+/g, " ");
      const answer = say(about);
      console.log(`  ASKS  ${about.slice(0, 700)}\n  ->    ${answer}`);
      await request.getByRole("button", { name: answer, exact: true }).click();
      await sleep(500);
    } else if (!(await page.getByRole("button", { name: "Stop" }).count())) break;
    await sleep(200);
  }
  const parts = await page.locator(".message, .tool").evaluateAll((all) =>
    all.map((part) => {
      for (const details of part.querySelectorAll("details")) details.open = true;
      if (part.tagName === "DETAILS") part.open = true;
      return `${part.className}: ${part.innerText.replace(/\s+/g, " ")}`;
    }),
  );
  const conversation = page.url();
  for (const part of parts.slice(shown.get(conversation) ?? 0)) console.log(`  ${part.slice(0, 900)}`);
  shown.set(conversation, parts.length);
  for (const problem of await page.locator(".problem").allInnerTexts()) console.log(`  PROBLEM ${problem}`);
  console.log(`  (${((Date.now() - begin) / 1000).toFixed(1)} s; the lamp: ${lamp.text.trim().split("\n").at(-1)})`);
}

/** The chat app, where the first agent can be made. */
async function begin() {
  mixion = start();
  await isReady();
  const browser = await chromium.launch({ channel: "msedge" });
  page = await (await browser.newContext({ viewport: { width: 1200, height: 1000 } })).newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (error) => errors.push(error.stack));
  await page.goto("http://localhost:7498");
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(mixion.text)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await sleep(500);
  await page.goto("http://localhost:7498/");
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();

  const servers = page.locator('[data-plugin="models"]');
  await servers.getByRole("button", { name: /Approve/ }).click();
  await sleep(6000);
  if (!(await servers.locator("details").evaluate((element) => element.open))) await servers.locator("summary").click();
  // A question to LM Studio would load a model.
  for (const button of await servers.getByRole("button", { name: /^Remove (LM Studio|Ollama)$/ }).all()) await button.click();
  await servers.getByRole("button", { name: "Add another" }).click();
  await servers.locator("fieldset").last().getByLabel("New, Name").fill("Real");
  await page.getByLabel("Real, Address").fill(MODEL_URL);
  await servers.getByRole("button", { name: /^Save/ }).click();
  await sleep(4000);
  await page.locator('[data-plugin="pi"]').getByRole("button", { name: /Approve/ }).click();
  await sleep(5000);
  lamp = run("examples/lamp.ts", "Garden");
  await sleep(2500);
  await page.getByRole("link", { name: /Clients/ }).click();
  await sleep(1000);
  await page.getByRole("button", { name: "Approve", exact: true }).first().click();
  await sleep(1500);

  await page.goto(CHAT);
  await page.getByRole("heading", { name: "Welcome" }).waitFor();
  await sleep(1500);
}

export async function restart() {
  kill(mixion);
  await sleep(1500);
  mixion = start();
  await isReady();
  await sleep(7000);
  await page.reload();
  await sleep(1500);
}

/** Runs a test, and removes what it has made also when it fails. */
export async function play(test) {
  try {
    await begin();
    await test();
  } catch (error) {
    process.exitCode = 1;
    console.log("FAILED", error.message, mixion?.text.slice(-1800));
    await page?.screenshot({ path: `${here}/failed.png` });
  } finally {
    console.log("page errors:", errors);
    console.log("told by MiXion:", mixion?.text.split("\n").filter((line) => /\[(pi|chat|mcp)\]/.test(line)).join(" / ") || "nothing");
    await page?.context().browser()?.close();
    for (const child of children) if (child.exitCode === null) kill(child);
    await sleep(1500);
    rmSync(data, { recursive: true, force: true, maxRetries: 5 });
    process.exit();
  }
}
