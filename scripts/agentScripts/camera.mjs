// A camera from a pretended Home Assistant: in the Explorer, and in the flow from examples/flows.
// Its pictures are red and blue in turn, and somebody rings at the door every 20 seconds.
import { execSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { divide } from "./parts.mjs";
import { here, root } from "./place.mjs";

const HOST = "http://localhost:7498";
const HOME = "http://127.0.0.1:7497";
const data = mkdtempSync(`${here}/data-`);
const env = { ...process.env, MIXION_KEYS: `${data}/keys` };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const errors = [];
const started = [];
let page;
const part = divide(["explorer", "flow"], (name) => page?.screenshot({ path: `${here}/failed-${name}.png` }));

const run = (...args) => {
  const child = spawn("bun", args, { cwd: root, env });
  child.text = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (piece) => (child.text += piece));
  started.push(child);
  return child;
};
const check = (name, isTrue, detail = "") => {
  console.log(isTrue ? "ok    " : "WRONG ", name, detail);
  if (!isTrue) process.exitCode = 1;
};
const asked = async () => Number(await (await fetch(`${HOME}/pictures`)).text());
/** How often the camera is asked during a time. */
const askedDuring = async (ms) => {
  const before = await asked();
  await sleep(ms);
  return (await asked()) - before;
};
/** Which colours the picture has during two seconds. */
const coloursOf = async (canvas) => {
  const seen = new Set();
  for (let count = 0; count < 20; count++) {
    const [red, , blue] = await canvas.evaluate((element) => [...element.getContext("2d").getImageData(30, 20, 1, 1).data]);
    seen.add(red > 150 ? "red" : blue > 150 ? "blue" : `${red},${blue}`);
    await sleep(100);
  }
  return [...seen].sort().join();
};
const openPage = async (context) => {
  const opened = await context.newPage();
  opened.setDefaultTimeout(15_000);
  opened.on("pageerror", (error) => errors.push(error.stack));
  return opened;
};

try {
  const home = run("connectors/homeassistant/test/fake.ts", "7497");
  while (!home.text.includes("The token is")) await sleep(100);
  const token = /The token is (\S+)/.exec(home.text)[1];
  const mixion = run("mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data);
  while (!mixion.text.includes("Open http")) await sleep(100);
  const browser = await chromium.launch({ channel: "msedge" });
  const context = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  page = await openPage(context);
  await page.goto(HOST);
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(mixion.text)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();
  const card = page.locator('[data-plugin="homeassistant"]');
  await card.getByRole("button", { name: /Approve/ }).click();
  await sleep(1500);
  if (!(await card.locator("details").evaluate((element) => element.open))) await card.locator("summary").click();
  await card.getByLabel("Address").fill(HOME);
  await card.getByLabel("Access token").fill(token);
  await card.getByLabel("Include cameras").check();
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${here}/camera-settings.png` });
  await card.getByRole("button", { name: /^Save/ }).click();
  await sleep(4000);

  await part("explorer", async () => {
    await page.goto(`${HOST}/apps/explorer/#/object/plugin-homeassistant/camera.doorbell_fluent`);
    const row = page.locator('[data-port="outs.video"]');
    await row.waitFor();
    check("nothing is asked for before somebody watches", (await askedDuring(1500)) === 0);
    await row.getByRole("button", { name: "Receive" }).click();
    await row.getByRole("img").waitFor();
    const colours = await coloursOf(row.getByRole("img"));
    check("the picture changes", colours === "blue,red", colours);
    const text = (await row.innerText()).replace(/\s+/g, " ");
    check("it tells what it gets", /\d a second.*JPEG, 64 × 48/.test(text), text);
    await page.screenshot({ path: `${here}/camera-explorer.png` });
    await row.getByRole("button", { name: "Stop" }).click();
    await sleep(500);
    check("the camera rests again", (await askedDuring(1500)) === 0);
    check("the picture is gone", (await row.getByRole("img").count()) === 0);
  });

  await part("flow", async () => {
    const station = await openPage(context);
    await station.goto(`${HOST}/apps/audio/`);
    await station.getByRole("button", { name: "Hold to talk" }).waitFor();
    await page.bringToFront();
    await page.goto(`${HOST}/apps/flow/`);
    await page.locator('input[type="file"]').setInputFiles(join(root, "examples/flows/somebody-at-the-door.json"));
    await page.getByLabel("Instead of A browser with the Audio app").selectOption({ index: 1 });
    await page.screenshot({ path: `${here}/camera-import.png` });
    await page.getByRole("button", { name: "Import", exact: true }).last().click();
    await page.locator("section.node").first().waitFor();
    await page.getByRole("button", { name: "Show all" }).click();
    await page.locator('[data-node="aMinute"] header').click();
    await page.getByLabel("Selected").getByLabel(/seconds/).first().fill("4");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Deploy" }).click();
    await sleep(2500);
    const problems = (await page.locator(".problem").allInnerTexts()).join(" | ");
    check("the flow has no problems", problems === "", problems);
    const screen = page.locator('[data-node="screen"]');
    const picture = screen.getByRole("img", { name: /Picture/ });
    const off = screen.getByText("Off", { exact: true });
    // Somebody may just have rung.
    await off.waitFor({ timeout: 30_000 });
    await sleep(500);
    check("the camera rests until somebody rings", (await askedDuring(1000)) === 0);
    await picture.waitFor({ timeout: 30_000 });
    const colours = await coloursOf(picture);
    check("the picture is shown when somebody rings", colours === "blue,red", colours);
    await page.screenshot({ path: `${here}/camera-flow.png` });
    await off.waitFor({ timeout: 15_000 });
    await sleep(500);
    check("and goes away again", !(await picture.isVisible()) && (await askedDuring(1000)) === 0);

    // With another page in front, nobody sees it. Headless browsers never hide a page themselves.
    await screen.getByRole("switch").or(screen.getByRole("checkbox")).first().click();
    await picture.waitFor();
    const hide = (isHidden) =>
      page.evaluate((hidden) => {
        Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      }, isHidden);
    await hide(true);
    await sleep(500);
    check("a page that nobody sees does not keep the camera on", (await askedDuring(1000)) === 0);
    await hide(false);
    await picture.waitFor();
    check("it goes on when the page is seen again", (await askedDuring(1000)) >= 3);
    const voice = (await page.locator('[data-node="mouth"]').innerText()).replace(/\s+/g, " ");
    console.log("       the node that speaks, without a model for speech:", voice);
  });

  check("no page errors", errors.length === 0, errors.join("\n"));
  check("the token is not in the log", !mixion.text.includes(token));
  console.log("told by MiXion:", mixion.text.split("\n").filter((line) => /error|warn|fail/i.test(line)).join(" / ") || "nothing");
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
