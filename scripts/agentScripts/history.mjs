// Graphs with several lines that begin with what happened earlier, in the flows from examples/flows.
// "home" uses a pretended Home Assistant, and "electricity" asks the real Energinet on the internet.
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
const part = divide(["home", "electricity"], (name) => page?.screenshot({ path: `${here}/failed-${name}.png` }));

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
const until = async (isTrue, what, ms = 20_000) => {
  const end = Date.now() + ms;
  while (!(await isTrue())) {
    if (Date.now() > end) throw new Error(`Did not happen in time: ${what}`);
    await sleep(100);
  }
};
const cardOf = async (plugin) => {
  await page.goto(HOST);
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();
  const card = page.locator(`[data-plugin="${plugin}"]`);
  await card.getByRole("button", { name: /Approve/ }).click();
  return card;
};
const importFlow = async (file) => {
  await page.goto(`${HOST}/apps/flow/`);
  await page.locator('input[type="file"]').setInputFiles(join(root, "examples/flows", file));
  await page.getByRole("dialog").getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.locator("section.node").first().waitFor();
  await page.getByRole("button", { name: "Show all" }).click();
  await page.getByRole("button", { name: "Deploy" }).click();
};
const graph = (node) => page.locator(`[data-node="${node}"] .own`);
const namesIn = (node) => graph(node).locator(".mx-graph-names .name").allInnerTexts();
/** How much of the width each line covers, how many pieces it has, and if it is more than a few values. */
const linesIn = (node) =>
  graph(node)
    .locator("path.line")
    .evaluateAll((paths) =>
      paths.map((path) => ({
        isLong: path.getBBox().width / path.ownerSVGElement.clientWidth > 0.7 && path.getAttribute("d").length > 100,
        pieces: path.getAttribute("d").split("M").length - 1,
        colour: getComputedStyle(path).stroke,
      })),
    );
const pictures = async (name) => {
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: `${here}/${name}-${colorScheme}.png` });
  }
};

try {
  const home = run("connectors/homeassistant/test/fake.ts", "7497");
  const mixion = run("mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data);
  await until(() => home.text.includes("The token is") && mixion.text.includes("Open http"), "the start", 60_000);
  const token = /The token is (\S+)/.exec(home.text)[1];
  const browser = await chromium.launch({ channel: "msedge" });
  page = await (await browser.newContext({ viewport: { width: 1500, height: 950 } })).newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => errors.push(error.stack));
  await page.goto(HOST);
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(mixion.text)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).waitFor();

  await part("home", async () => {
    const card = await cardOf("homeassistant");
    await card.getByLabel("Address").waitFor({ state: "attached" });
    if (!(await card.locator("details").evaluate((element) => element.open))) await card.locator("summary").click();
    await card.getByLabel("Address").fill(HOME);
    await card.getByLabel("Access token").fill(token);
    await card.getByRole("button", { name: /^Save/ }).click();
    await until(() => mixion.text.includes("Connected to Home Assistant"), "the connection");
    await importFlow("temperatures-at-home.json");
    await until(async () => (await linesIn("graph")).length === 3, "three lines");
    await until(async () => (await linesIn("graph")).every(({ isLong }) => isLong), "the history");
    const lines = await linesIn("graph");
    const names = await namesIn("graph");
    check("the lines have names and values", names.length === 3 && /^Outside -?[\d.]+ °C$/.test(names[0]), names.join(" | "));
    check("each has a colour", new Set(lines.map(({ colour }) => colour)).size === 3, lines.map(({ colour }) => colour).join(" "));
    check("there is a hole while the freezer could not be reached", lines.map(({ pieces }) => pieces).join() === "1,1,2", lines.map(({ pieces }) => pieces).join());
    const before = names[0];
    await until(async () => (await namesIn("graph"))[0] !== before, "a new value");
    check("a new value is shown", true, (await namesIn("graph"))[0]);
    const svg = graph("graph").locator("svg");
    const box = await svg.boundingBox();
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2);
    const tip = graph("graph").locator(".mx-graph-tip");
    await tip.waitFor();
    check("the pointer reads all lines at the same time", (await tip.locator("div").count()) === 3, (await tip.innerText()).replace(/\s+/g, " "));
    await page.locator('[data-node="graph"]').screenshot({ path: `${here}/history-node.png` });
    await pictures("history-home");
    await page.mouse.move(5, 900);
    await page.locator('[data-node="graph"] header').click();
    await page.getByLabel("Selected").getByLabel(/hours/i).first().fill("2");
    await page.keyboard.press("Enter");
    const label = async () => (await graph("graph").locator(".below text").allTextContents()).join(" ");
    const was = await label();
    await page.getByRole("button", { name: "Deploy" }).click();
    await until(async () => (await label()) !== was, "fewer hours");
    check("other hours are used", true, await label());
  });

  await part("electricity", async () => {
    await cardOf("energinet");
    await until(() => mixion.text.includes("the power system are shared"), "Energinet");
    await importFlow("danish-electricity.json");
    await until(async () => (await linesIn("power")).length === 5 && (await linesIn("price")).length === 2 && (await linesIn("co2")).length === 2, "all lines", 60_000);
    await until(async () => [...(await linesIn("power")), ...(await linesIn("price")), ...(await linesIn("co2"))].every(({ isLong }) => isLong), "the last day", 60_000);
    const names = await Promise.all(["power", "price", "co2"].map(namesIn));
    check("lines from one object are called what the port is", names[0].some((name) => /^Solar /.test(name)), names[0].join(" | "));
    check("and others what the object is", /^Electricity west .*kWh$/.test(names[1][0]), names.slice(1).flat().join(" | "));
    await pictures("history-electricity");
  });

  const problems = (await page.locator(".problem").allInnerTexts()).join(" | ");
  check("the flow has no problems", problems === "", problems);
  check("no page errors", errors.length === 0, errors.join("\n"));
  check("the token is not in the log", !mixion.text.includes(token));
  console.log("told by MiXion:", mixion.text.split("\n").filter((line) => /error|warn|fail|cannot/i.test(line)).join(" / ") || "nothing");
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
