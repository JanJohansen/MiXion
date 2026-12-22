// The tree of flows: folders, dragging, names, and what a flow does while that happens.
import { execSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { chromium } from "playwright-core";
import { here, root } from "./place.mjs";

const data = mkdtempSync(`${here}/data-`);
const errors = [];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
let out = "";
let browser, page;
const mixion = spawn("bun", ["mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data], {
  cwd: root,
  env: { ...process.env, MIXION_KEYS: `${data}/keys` },
});
for (const stream of [mixion.stdout, mixion.stderr]) stream.on("data", (chunk) => (out += chunk));

try {
  while (!out.includes("Open http")) await sleep(100);
  browser = await chromium.launch({ channel: "msedge" });
  page = await (await browser.newContext({ viewport: { width: 1300, height: 820 } })).newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => errors.push(error.stack));
  await page.goto("http://localhost:7498");
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(out)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("navigation", { name: "Apps" }).waitFor();
  await page.goto("http://localhost:7498/apps/flow/");

  const tree = page.locator(".tree");
  /** Each row with its depth, such as "Light > Hall". */
  const rows = () => tree.locator(".row").evaluateAll((all) => all.map((row) => `${"  ".repeat(Number(row.style.getPropertyValue("--depth")))}${row.innerText.trim().replace(/\s+/g, " ")}`));
  async function expectRows(what, ...wanted) {
    const end = Date.now() + 6000;
    for (;;) {
      const found = await rows();
      if (JSON.stringify(found) === JSON.stringify(wanted)) return console.log("ok  ", what);
      if (Date.now() > end) throw new Error(`${what}: ${JSON.stringify(found)}`);
      await sleep(50);
    }
  }
  const row = (name) => tree.locator(".row").filter({ hasText: name });

  for (const name of ["Evening", "Night", "Prices"]) {
    await page.getByRole("button", { name: "New flow" }).click();
    await page.getByPlaceholder("Name of the flow").fill(name);
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name, exact: true }).waitFor();
  }
  await expectRows("flows without a folder", "Evening", "Night", "Prices");
  await page.getByLabel("Folder", { exact: true }).fill(" Energy / ");
  await page.getByLabel("Folder", { exact: true }).press("Tab");
  await expectRows("a folder is made by its name", "Energy", "  Prices", "Evening", "Night");
  await row("Evening").getByRole("link").click();
  await page.getByRole("heading", { name: "Evening", exact: true }).waitFor();
  await page.getByLabel("Folder", { exact: true }).fill("Light/Hall");
  await page.getByLabel("Folder", { exact: true }).press("Tab");
  await expectRows("a folder in a folder", "Energy", "  Prices", "Light", "  Hall", "    Evening", "Night");

  // While it is held, the folder that it would go to is shown.
  const from = await row("Night").boundingBox();
  const to = await row("Hall").boundingBox();
  await page.mouse.move(from.x + 60, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + 12, { steps: 6 });
  await tree.locator(".row.over").first().waitFor();
  await page.screenshot({ path: `${here}/folders-drag.png` });
  await page.mouse.up();
  await expectRows("a flow is dragged into a folder", "Energy", "  Prices", "Light", "  Hall", "    Evening", "    Night");
  await row("Hall").dragTo(row("Energy"));
  await expectRows("a folder is dragged with everything in it", "Energy", "  Hall", "    Evening", "    Night", "  Prices");
  await row("Energy").dragTo(row("Hall"));
  await expectRows("but not into itself", "Energy", "  Hall", "    Evening", "    Night", "  Prices");

  await row("Hall").hover();
  await page.getByRole("button", { name: "Rename the folder Hall" }).click();
  await page.getByLabel("Name of the folder").fill("Corridor");
  await page.keyboard.press("Enter");
  await expectRows("a folder gets another name", "Energy", "  Corridor", "    Evening", "    Night", "  Prices");
  await row("Corridor").getByRole("button", { name: "Corridor", exact: true }).click();
  await expectRows("a folder is closed", "Energy", "  Corridor 2", "  Prices");
  await page.reload();
  await expectRows("also after the page has been loaded again", "Energy", "  Corridor 2", "  Prices");

  await row("Prices").getByRole("link").click();
  await page.getByRole("heading", { name: "Prices", exact: true }).waitFor();
  await page.getByLabel("Name", { exact: true }).fill("Electricity");
  await page.getByLabel("Name", { exact: true }).press("Tab");
  await expectRows("a flow gets another name", "Energy", "  Corridor 2", "  Electricity");
  await page.getByLabel("Find a node").fill("Constant");
  await page.getByLabel("Palette").locator(".item > button:first-child").first().click();
  await page.getByRole("button", { name: "Deploy" }).click();
  await row("Electricity").locator(".state.running").waitFor();
  console.log("ok   ", "the tree shows that a flow runs");
  await row("Electricity").dragTo(page.locator(".tree"), { targetPosition: { x: 100, y: (await page.locator(".tree").boundingBox()).height - 3 } });
  await expectRows("a flow is dragged out of its folder", "Energy", "  Corridor 2", "Electricity");
  await row("Electricity").locator(".state.running").waitFor();
  await page.screenshot({ path: `${here}/folders.png` });
} catch (error) {
  console.log("FAILED", error.message, out.slice(-300));
  await page?.screenshot({ path: `${here}/failed.png` });
  process.exitCode = 1;
} finally {
  console.log("page errors:", errors);
  await browser?.close();
  execSync(process.platform === "win32" ? `taskkill /PID ${mixion.pid} /T /F` : `kill ${mixion.pid}`, { stdio: "ignore" });
  await sleep(1000);
  rmSync(data, { recursive: true, force: true, maxRetries: 5 });
}
