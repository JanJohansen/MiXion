// Streams in a browser: they are received in the Explorer, linked, recorded, and linked in a flow.
import { execSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { chromium } from "playwright-core";
import { divide } from "./parts.mjs";
import { here, root } from "./place.mjs";

const HOME = "http://localhost:7498";
const data = mkdtempSync(`${here}/data-`);
const env = { ...process.env, MIXION_KEYS: `${data}/keys`, MIXION_URL: "ws://127.0.0.1:7499" };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const errors = [];
const started = [];
let page;
const part = divide(["explorer", "recorder", "flow"], (name) => page?.screenshot({ path: `${here}/failed-${name}.png` }));

const run = (...args) => {
  const child = spawn("bun", args, { cwd: root, env });
  child.text = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (child.text += chunk));
  started.push(child);
  return child;
};
const check = (name, isTrue, detail = "") => {
  console.log(isTrue ? "ok    " : "WRONG ", name, detail);
  if (!isTrue) process.exitCode = 1;
};
const row = (port) => page.locator(`[data-port="${port}"]`);
const last = (child) => child.text.trim().split("\n").at(-1);

try {
  const mixion = run("mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data);
  while (!mixion.text.includes("Open http")) await sleep(100);
  const browser = await chromium.launch({ channel: "msedge" });
  page = await (await browser.newContext({ viewport: { width: 1200, height: 1000 } })).newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => errors.push(error.stack));
  await page.goto(HOME);
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(mixion.text)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await sleep(500);
  const example = run("examples/streams.ts");
  await sleep(2500);
  await page.goto(`${HOME}/`);
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();
  await page.getByRole("link", { name: /Clients/ }).click();
  await page.getByRole("button", { name: "Approve", exact: true }).first().click();
  await sleep(1500);

  const STORYTELLER = `${HOME}/apps/explorer/#/object/example-streams/storyteller`;

  // --- The Explorer ---
  await part("explorer", async () => {
    await page.goto(STORYTELLER);
    await row("outs.story").waitFor();
    check("nothing runs before somebody receives", !/ on/.test(example.text), example.text.trim());
    await row("outs.story").getByRole("button", { name: "Receive" }).click();
    await sleep(1500);
    check("the story comes", (await row("outs.story").innerText()).includes("lamp") || (await row("outs.story").innerText()).includes("house"));
    await row("outs.tone").getByRole("button", { name: "Receive" }).click();
    await row("outs.power").getByRole("button", { name: "Receive" }).click();
    await sleep(3200);
    check("the rate of the audio", /\d+ a second, .*kB\/s/.test(await row("outs.tone").innerText()), (await row("outs.tone").innerText()).replace(/\s+/g, " "));
    check("records have their values", (await row("outs.power").locator("li").count()) >= 2);
    await page.screenshot({ path: `${here}/streams-explorer.png`, fullPage: true });
    await row("outs.story").getByRole("button", { name: "Stop" }).click();
    await row("outs.tone").getByRole("button", { name: "Stop" }).click();
    await sleep(500);
    check("what nobody receives is off", /The story is off/.test(example.text) && /The tone is off/.test(example.text));
  });

  // --- The Recorder ---
  await part("recorder", async () => {
    await page.goto(STORYTELLER);
    await row("outs.tone").getByRole("button", { name: "Record…" }).waitFor({ state: "detached" });
    await row("outs.power").getByRole("button", { name: "Record…" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^Record/ }).click();
    await sleep(3500);
    const entries = await page.getByRole("dialog").locator("ol li").count();
    check("records are recorded", entries >= 2, `${entries} entries`);
    check("records have no shortest time between values", !(await page.getByRole("dialog").innerText()).includes("At most one value"));
    await page.screenshot({ path: `${here}/streams-history.png` });
    await page.goto("about:blank");
    await sleep(800);
    check("the Recorder is enough to keep it on", !/Power is off/.test(example.text.slice(example.text.lastIndexOf("Power is on"))));
  });

  // --- A flow ---
  await part("flow", async () => {
    await page.goto(`${HOME}/apps/flow/`);
    await page.getByRole("button", { name: "New flow" }).click();
    await page.getByPlaceholder("Name of the flow").fill("Story");
    await page.keyboard.press("Enter");
    const palette = page.getByLabel("Palette");
    for (const name of ["Storyteller", "Listener"]) {
      await page.getByLabel("Find a node").fill(name);
      await sleep(400);
      await palette.locator(".item > button:first-child").filter({ hasText: name }).first().click();
      await sleep(400);
    }
    await page.getByRole("button", { name: "Show all" }).click();
    await page.locator('.dot[data-side="from"][data-end$=".story"]').focus();
    await page.keyboard.press("Enter");
    await page.locator('.dot[data-side="to"][data-end$=".text"]').focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Deploy" }).click();
    await sleep(6000);
    const problems = await page.locator(".problem").allInnerTexts();
    check("the flow has no problems", problems.length === 0, problems.join(" | "));
    const heard = await page.locator("section.node").last().innerText();
    check("the listener hears the story", /story|lamp|So the|Once/.test(heard), heard.replace(/\s+/g, " "));
    await page.screenshot({ path: `${here}/streams-flow.png` });

    // The Explorer shows its link.
    await page.goto(`${HOME}/apps/explorer/#/object/example-streams/listener`);
    await row("ins.text").waitFor();
    await sleep(800);
    check("the link is shown", (await row("ins.text").innerText()).includes("toryteller"), (await row("ins.text").innerText()).replace(/\s+/g, " "));
    await row("ins.text").getByRole("button", { name: "Receive" }).click();
    await sleep(1500);
    check("an input gives what it is linked to", (await row("ins.text").locator(".text").innerText()).length > 3);
  });

  check("no page errors", errors.length === 0, errors.join("\n"));
  console.log("told by MiXion:", mixion.text.split("\n").filter((line) => /error|warn|fail/i.test(line)).join(" / ") || "nothing", "| the example:", last(example));
} catch (error) {
  console.log("FAILED", error.message, started.map(({ text }) => text.slice(-1200)).join("\n---\n"));
  process.exitCode = 1;
  await page?.screenshot({ path: `${here}/failed.png` });
} finally {
  await page?.context().browser()?.close();
  for (const { pid } of started) {
    try {
      execSync(process.platform === "win32" ? `taskkill /PID ${pid} /T /F` : `kill ${pid}`, { stdio: "ignore" });
    } catch {}
  }
  await sleep(1500);
  rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  process.exit();
}
