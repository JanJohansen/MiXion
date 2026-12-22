// Shared values: made in the editor, set on a node, renamed and removed.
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

const palette = () => page.getByLabel("Palette");
const node = (name) => page.locator("section.node", { hasText: name });
async function newFlow(name) {
  await page.getByRole("button", { name: "New flow" }).click();
  await page.getByPlaceholder("Name of the flow").fill(name);
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name, exact: true }).waitFor();
}
async function deploy() {
  await page.getByRole("button", { name: "Deploy" }).click();
  await page.getByText("Running", { exact: true }).waitFor();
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
  await newFlow("First");

  await page.getByRole("button", { name: "New shared value" }).click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Somebody is home");
  await page.getByLabel("What it is for").fill("On while one of us is at home");
  await page.screenshot({ path: `${here}/shared-dialog.png` });
  await page.getByRole("button", { name: "Make it" }).click();
  await node("Somebody is home").getByText("Shared value", { exact: true }).waitFor();
  ok("the new value is in the flow");

  await page.getByRole("button", { name: "New shared value" }).click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Mode");
  await page.getByRole("dialog").getByRole("combobox").selectOption("choice");
  await page.getByLabel("The choices, one on each line").fill("Home\nAway\nNight");
  await page.getByRole("button", { name: "Make it" }).click();
  await node("Mode").getByRole("combobox").selectOption("Night");
  ok("a choice can be set on the node");

  await deploy();
  await page.reload();
  await node("Mode").getByRole("combobox").waitFor();
  const mode = await node("Mode").getByRole("combobox").evaluate((field) => field.selectedOptions[0].textContent);
  if (!/Night/.test(mode)) throw new Error(`The choice is now ${mode}`);

  const control = node("Somebody is home").locator(".controls").locator("input, button, [role=switch]").first();
  await control.click();
  await node("Somebody is home").locator(".port").getByText(/^(on|true)$/i).first().waitFor();
  ok("it is turned on by hand, and the output follows");
  await page.screenshot({ path: `${here}/shared-flow.png` });

  await palette().getByRole("button", { name: "Edit Somebody is home" }).click();
  await page.getByText("It is used in: First").waitFor();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Anybody home");
  await page.getByRole("button", { name: "Save" }).click();
  await palette().getByRole("button", { name: "Edit Anybody home" }).waitFor();
  await node("Anybody home").waitFor();
  ok("it is renamed, and the node too");

  page.on("dialog", (dialog) => {
    ok("asked:", JSON.stringify(dialog.message()));
    void dialog.accept();
  });
  await palette().getByRole("button", { name: "Edit Anybody home" }).click();
  await page.getByText("It is used in: First").waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await palette().getByRole("button", { name: "Edit Anybody home" }).waitFor({ state: "detached" });
  ok("it is removed");
  await page.screenshot({ path: `${here}/shared-removed.png` });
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
