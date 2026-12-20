// A camera from a pretended Home Assistant: in the Explorer, and in the flow from examples/flows.
// Its pictures are red and blue in turn, and somebody rings at the door every 20 seconds. Then a
// pretended camera with RTSP, H.264 and sound, in the plugin Cameras.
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
/** A page with its sound turned on, which the flows speak in. */
let station;
const openStation = async () => {
  if (station) return;
  station = await openPage(page.context());
  await station.goto(`${HOST}/#/home/settings`);
  await station.getByLabel("Use the microphone").check();
  await station.getByText("Flows know it as").waitFor();
  await page.bringToFront();
};
const part = divide(["explorer", "dashboard", "flow", "h264"], (name) => page?.screenshot({ path: `${here}/failed-${name}.png` }));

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
  // Counts the pieces of sound that are played, if they are not silent.
  await opened.addInitScript(() => {
    window.played = 0;
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.context.state === "running" && this.buffer.getChannelData(0).some((sample) => Math.abs(sample) > 0.01)) window.played++;
      return start.apply(this, args);
    };
  });
  opened.on("pageerror", (error) => errors.push(error.stack));
  return opened;
};

try {
  const home = run("connectors/homeassistant/test/fake.ts", "7497");
  const camera = run("connectors/cameras/test/fake.ts", "7496");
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

  await part("dashboard", async () => {
    await page.goto(`${HOST}/apps/dashboard/`);
    await page.getByRole("button", { name: "New dashboard" }).click();
    await page.getByPlaceholder("Name of the dashboard").fill("Door");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Add a tile" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Search for objects").fill("camera.doorbell_fluent");
    await dialog.getByRole("radio", { name: "Doorbell fluent" }).check();
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    const picture = page.getByRole("img", { name: /Picture from/, includeHidden: true });
    await page.getByRole("button", { name: "Done" }).click();
    await picture.waitFor();
    const colours = await coloursOf(picture);
    check("the tile shows the camera", colours === "blue,red", colours);
    await page.screenshot({ path: `${here}/camera-dashboard.png` });
    const fit = () => picture.evaluate((canvas) => getComputedStyle(canvas).objectFit);
    const filled = await fit();
    await page.getByRole("button", { name: /Show the whole picture/ }).click();
    const whole = await fit();
    await page.getByRole("button", { name: /Show the whole picture/ }).click();
    check("the picture fills the tile, until somebody presses it", [filled, whole, await fit()].join() === "cover,contain,cover", `${filled}, ${whole}`);
    await page.goto("about:blank");
    await sleep(500);
    check("without the page, the camera rests", (await askedDuring(1000)) === 0);

    // A tile with what a plugin draws in its own way, for an object that is not in a flow.
    await page.goto(`${HOST}/apps/explorer/#/offer`);
    await page.locator('a[href^="#/offer/"]', { has: page.getByText("Graph", { exact: true }) }).click();
    await page.getByLabel("Name", { exact: true }).fill("A drawing");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("heading", { name: "A drawing" }).waitFor();
    await page.goto(`${HOST}/apps/dashboard/`);
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByRole("button", { name: "Add a tile" }).click();
    await dialog.getByRole("radio", { name: "A drawing" }).check();
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await page.getByRole("group", { name: "A drawing" }).or(page.locator("[data-tile]", { hasText: "A drawing" })).first().getByText("Nothing to show yet").waitFor();
    check("a plugin draws in a tile", true);
    await page.screenshot({ path: `${here}/camera-dashboard-area.png` });
  });

  await part("flow", async () => {
    await openStation();
    await page.goto(`${HOST}/apps/flow/`);
    await page.locator('input[type="file"]').setInputFiles(join(root, "examples/flows/somebody-at-the-door.json"));
    await page.getByLabel("Instead of A browser with its sound turned on").selectOption({ index: 1 });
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

  await part("h264", async () => {
    while (!camera.text.includes("A pretended camera")) await sleep(100);
    const [, address, user, password] = /at (\S+), with the user (\S+) and the password (.+)/.exec(camera.text);
    await page.goto(HOST);
    await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();
    const card = page.locator('[data-plugin="cameras"]');
    await card.getByRole("button", { name: /Approve/ }).click();
    await sleep(1500);
    if (!(await card.locator("details").evaluate((element) => element.open))) await card.locator("summary").click();
    await card.getByRole("button", { name: "Add another" }).click();
    const box = card.locator('[data-entry="+1"]');
    await box.getByLabel("New, Name").fill("Doorbell");
    await box.getByLabel("Doorbell, Address").fill(address);
    await box.getByLabel("Doorbell, User").fill(user);
    await box.getByLabel("Doorbell, Password").fill(password.trim());
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${here}/camera-h264-settings.png` });
    await card.getByRole("button", { name: /^Save/ }).click();
    await sleep(4000);

    const sending = () => Number(/Sending: (\d+)/.exec(camera.text.split("\n").filter((line) => line.startsWith("Sending")).at(-1) ?? "")?.[1] ?? 0);
    const stopped = () => Number(/Stopped: (\d+)/.exec(camera.text.split("\n").filter((line) => line.startsWith("Stopped")).at(-1) ?? "")?.[1] ?? 0);
    await page.goto(`${HOST}/apps/explorer/#/object/plugin-cameras/doorbell`);
    const row = page.locator('[data-port="outs.video"]');
    await row.waitFor();
    await sleep(1000);
    check("the camera is not asked before somebody watches", sending() === 0);
    await row.getByRole("button", { name: "Receive" }).click();
    const canvas = row.getByRole("img");
    await canvas.waitFor();
    await sleep(1200);
    const text = (await row.innerText()).replace(/\s+/g, " ");
    check("it tells what it gets", /\d+ a second.*H\.264, 320 × 240/.test(text), text);
    // The test picture of ffmpeg has a counter that changes.
    const looks = new Set();
    for (let count = 0; count < 10; count++) {
      looks.add(await canvas.evaluate((element) => element.toDataURL().length));
      await sleep(150);
    }
    check("the picture moves", looks.size >= 3, `${looks.size} different pictures`);
    await page.screenshot({ path: `${here}/camera-h264-explorer.png` });
    const sound = page.locator('[data-port="outs.audio"]');
    await sound.getByRole("button", { name: "Receive" }).click();
    await sleep(1500);
    const heard = (await sound.innerText()).replace(/\s+/g, " ");
    check("its sound comes too", /16 kHz, one channel/.test(heard), heard);
    await sound.getByRole("button", { name: "Stop" }).click();
    await row.getByRole("button", { name: "Stop" }).click();
    await sleep(1000);
    check("the camera rests again", stopped() === 1 && sending() === 1, `${sending()} sent, ${stopped()} stopped`);

    await openStation();
    await page.goto(`${HOST}/apps/flow/`);
    await page.locator('input[type="file"]').setInputFiles(join(root, "examples/flows/somebody-at-the-door-video.json"));
    await page.getByLabel("Instead of A browser with its sound turned on").selectOption({ index: 1 });
    await page.getByRole("button", { name: "Import", exact: true }).last().click();
    await page.locator("section.node").first().waitFor();
    await page.getByRole("button", { name: "Show all" }).click();
    await page.getByRole("button", { name: "Deploy" }).click();
    await sleep(2500);
    // The speaker can only have one link to it, which the flow of the part before may have.
    const problems = (await page.locator(".problem").allInnerTexts())
      .filter((problem) => !/Runs with problems|station#ins.audio already has a link/.test(problem))
      .join(" | ");
    check("the flow with the camera itself has no problems", problems === "", problems);
    const screen = page.locator('[data-node="screen"]');
    await screen.getByRole("switch").or(screen.getByRole("checkbox")).first().click();
    const picture = screen.getByRole("img", { name: /Picture/ });
    await picture.waitFor();
    await sleep(500);
    check("the node shows H.264", await picture.isVisible());
    // The sound of the camera, without the speaker that the voice uses.
    const played = () => page.evaluate(() => window.played);
    check("no sound before somebody turns it on", (await played()) === 0);
    await screen.getByRole("button", { name: "Sound off" }).click();
    await page.waitForFunction(() => window.played > 10);
    check("then the sound of the camera is heard", (await screen.getByRole("button", { name: "Sound on" }).count()) === 1);
    await page.screenshot({ path: `${here}/camera-h264-flow.png` });
    await screen.getByRole("switch").or(screen.getByRole("checkbox")).first().click();
    await screen.getByText("Off", { exact: true }).waitFor();
    await sleep(500);
    const before = await played();
    await sleep(1000);
    check("and it ends with the picture", (await played()) === before);
  });

  check("no page errors", errors.length === 0, errors.join("\n"));
  check("the token is not in the log", !mixion.text.includes(token));
  check("the password of the camera is not in the log", !mixion.text.includes("secret password"));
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
