// What ports are for: on nodes, in the Inspector, and in the editor for functions. Also the node Time of day.
import { execSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { chromium } from "playwright-core";
import { here, root } from "./place.mjs";

const data = mkdtempSync(`${here}/data-`);
const errors = [];
const ok = (...text) => console.log("ok  ", ...text);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
let out = "";
let browser, page;
const mixion = spawn("bun", ["mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data], {
  cwd: root,
  env: { ...process.env, MIXION_KEYS: `${data}/keys` },
});
for (const stream of [mixion.stdout, mixion.stderr]) stream.on("data", (chunk) => (out += chunk));

async function expectTitle(place, wanted) {
  const title = await place.getAttribute("title");
  if (!title?.includes(wanted)) throw new Error(`Expected "${wanted}", and got "${title}"`);
  ok(JSON.stringify(title));
}

try {
  while (!out.includes("Open http")) await sleep(100);
  browser = await chromium.launch({ channel: "msedge" });
  page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => errors.push(error.stack));
  await page.goto("http://localhost:7498");
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(out)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("navigation", { name: "Apps" }).waitFor();
  await page.goto("http://localhost:7498/apps/flow/");
  await page.getByRole("button", { name: "New flow" }).click();
  await page.getByPlaceholder("Name of the flow").fill("Descriptions");
  await page.keyboard.press("Enter");

  const palette = page.getByLabel("Palette");
  await page.getByLabel("Find a node").fill("Off delay");
  await palette.locator(".item > button:first-child").filter({ hasText: "Off delay" }).click();
  const port = (node, name) => page.locator("section.node", { hasText: node }).locator(".port").filter({ has: page.getByText(name, { exact: true }) });
  await expectTitle(port("OffDelay", "input"), "Such as a motion sensor\ninput: state input, boolean");
  await expectTitle(port("OffDelay", "output"), "for a while after it");

  // A whole day, so that the result does not depend on when this runs.
  await page.getByLabel("Find a node").fill("Time of day");
  await palette.locator(".item > button:first-child").filter({ hasText: "Time of day" }).click();
  await page.getByLabel("from", { exact: true }).fill("7:30");
  await page.getByLabel("from", { exact: true }).press("Tab");
  await page.getByLabel("to", { exact: true }).fill("7:30");
  await page.getByLabel("to", { exact: true }).press("Tab");

  await page.getByRole("button", { name: "New function" }).click();
  await page.getByLabel("Name It starts").fill("Double");
  await page.getByLabel("What input 1 is for").fill("The number to double");
  await page.getByLabel("What output 1 is for").fill("Twice as much");
  await page.screenshot({ path: `${here}/descriptions-editor.png` });
  await page.getByRole("button", { name: "Save" }).click();
  await expectTitle(port("Double", "input"), "The number to double\ninput: state input, number");
  await expectTitle(port("Double", "output"), "Twice as much");

  await page.getByRole("button", { name: "Deploy" }).click();
  await page.getByText("Running", { exact: true }).waitFor();
  await port("TimeOfDay", "output").getByText(/^(on|true)$/i).waitFor();
  ok("Time of day is on all day");
  await page.locator("section.node", { hasText: "Double" }).locator("header").click();
  await expectTitle(page.getByLabel("Selected").locator("dt").first(), "Twice as much");
  await page.screenshot({ path: `${here}/descriptions-flow.png` });

  await page.getByRole("button", { name: /Edit|Change|code/i }).first().click();
  const kept = await page.getByLabel("What input 1 is for").inputValue();
  if (kept !== "The number to double") throw new Error(`The form lost it: "${kept}"`);
  ok("the form has it when it is opened again");
} catch (error) {
  console.log("FAILED", error.message, out.slice(-800));
  await page?.screenshot({ path: `${here}/failed.png` });
  process.exitCode = 1;
} finally {
  console.log("page errors:", errors);
  await browser?.close();
  execSync(process.platform === "win32" ? `taskkill /PID ${mixion.pid} /T /F` : `kill ${mixion.pid}`, { stdio: "ignore" });
  await sleep(1000);
  rmSync(data, { recursive: true, force: true });
}
