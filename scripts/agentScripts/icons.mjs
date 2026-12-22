// The icons and colours of nodes, in the palette, in a flow and in the Explorer, those of functions, and the size of nodes.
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

/** Waits until it is what it should be. */
async function expect(what, read, wanted) {
  const end = Date.now() + 8000;
  for (;;) {
    const found = await read();
    if (found === wanted) return console.log("ok  ", what);
    if (Date.now() > end) throw new Error(`${what}: ${found}, not ${wanted}`);
    await sleep(50);
  }
}
const iconIn = (place) => place.locator(".type-icon .icon").first().evaluate((icon) => /icons\/([a-z0-9-]+)\.svg/.exec(getComputedStyle(icon).maskImage)?.[1]);
const kindIn = (place) => place.locator(".type-icon").first().evaluate((icon) => /kind-(\w+)/.exec(icon.className)?.[1]);

try {
  while (!out.includes("Open http")) await sleep(100);
  browser = await chromium.launch({ channel: "msedge" });
  page = await (await browser.newContext({ viewport: { width: 1300, height: 860 }, colorScheme: "light" })).newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => errors.push(error.stack));
  page.on("response", (answer) => answer.url().includes("/icons/") && !answer.ok() && errors.push(`${answer.status()} ${answer.url()}`));
  await page.goto("http://localhost:7498");
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(out)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("navigation", { name: "Apps" }).waitFor();
  await page.goto("http://localhost:7498/apps/flow/");
  await page.getByRole("button", { name: "New flow" }).click();
  await page.getByPlaceholder("Name of the flow").fill("Icons");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Icons", exact: true }).waitFor();

  const palette = page.getByLabel("Palette");
  const item = (name) => palette.locator(".item > button:first-child").filter({ has: page.getByText(name, { exact: true }) });
  const node = (name) => page.locator("section.node", { hasText: name });
  for (const [name, icon, kind] of [["Off delay", "hourglass-medium", "time"], ["Text box", "textbox", "display"], ["Send", "paper-plane-tilt", "logic"], ["Graph", "chart-line", "display"], ["Tool", "wrench", "ai"]]) {
    await page.getByLabel("Find a node").fill(name);
    await expect(`${name} has its icon in the palette`, () => iconIn(item(name)), icon);
    await expect(`${name} has the colour of its kind`, () => kindIn(item(name)), kind);
    await item(name).click();
    await expect(`${name} has the same on its node`, () => iconIn(node(name)), icon);
  }

  // --- The size of a node ---
  const box = async (name) => Object.values(await node(name).evaluate((card) => ({ width: card.offsetWidth, height: card.offsetHeight }))).join(" x ");
  /** So far in the flow, whatever the zoom is. */
  async function dragCorner(name, right, down) {
    await page.getByRole("button", { name: "Show all", exact: true }).click();
    await node(name).locator("header").click();
    const corner = await node(name).locator(".corner").boundingBox();
    const scale = (await node(name).boundingBox()).width / (await node(name).evaluate((card) => card.offsetWidth));
    const [x, y] = [right * scale, down * scale];
    await page.mouse.move(corner.x + 8, corner.y + 8);
    await page.mouse.down();
    await page.mouse.move(corner.x + 8 + x, corner.y + 8 + y, { steps: 5 });
    await page.mouse.up();
  }
  const [width, height] = (await box("Graph")).split(" x ").map(Number);
  await dragCorner("Graph", 100, 60);
  await expect("a graph can be made larger", async () => {
    const [wider, higher] = (await box("Graph")).split(" x ").map(Number);
    return Math.abs(wider - width - 100) <= 10 && Math.abs(higher - height - 60) <= 10;
  }, true);
  const larger = await box("Graph");
  await page.reload();
  await node("Graph").waitFor();
  await expect("also after the page has been loaded again", () => box("Graph"), larger);
  await node("Graph").focus();
  await page.keyboard.press("ArrowDown");
  await expect("moving it keeps the size", () => box("Graph"), larger);
  await page.getByRole("button", { name: "Show all", exact: true }).click();
  await node("Graph").locator(".corner").dblclick();
  await expect("a double click gives the normal size", () => box("Graph"), `${width} x ${height}`);
  const off = await box("Off delay");
  await dragCorner("Off delay", -400, 200);
  await expect("a node without anything to show only gets another width", () => box("Off delay"), `160 x ${off.split(" x ")[1]}`);
  await node("Off delay").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect("the size can be changed with the keyboard", () => box("Off delay"), `170 x ${off.split(" x ")[1]}`);

  // --- A function chooses its own ---
  await page.getByLabel("Find a node").fill("");
  await page.getByRole("button", { name: "New function" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Average").fill("Double");
  await dialog.getByRole("button", { name: "Icon: function" }).click();
  await dialog.getByLabel("Search for an icon").fill("coffee");
  await page.screenshot({ path: `${here}/icons-picker.png` });
  await dialog.getByRole("button", { name: "coffee", exact: true }).click();
  await dialog.getByRole("button", { name: "Icon: coffee" }).waitFor();
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByLabel("Find a node").fill("Double");
  await expect("a function has the icon that was chosen", () => iconIn(item("Double")), "coffee");
  await expect("and the colour of own code", () => kindIn(item("Double")), "own");
  await page.getByLabel("Find a node").fill("");
  await page.screenshot({ path: `${here}/icons.png` });

  // --- In the Explorer ---
  await page.goto("http://localhost:7498/apps/explorer/#/type/Lamp@1");
  const type = (name) => page.locator(".list a").filter({ has: page.getByText(name, { exact: true }) });
  await expect("a type has its icon in the Explorer", () => iconIn(type("Lamp")), "lightbulb");
  await expect("a lamp is a device", () => kindIn(type("Lamp")), "device");
  await page.screenshot({ path: `${here}/icons-explorer.png` });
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
