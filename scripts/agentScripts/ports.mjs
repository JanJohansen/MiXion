// Ports and links in the flow editor: the groups of the palette, the symbols and their colours, the names of the
// types, and what a refused link tells.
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
    const found = JSON.stringify(await read());
    if (found === JSON.stringify(wanted)) return console.log("ok  ", what);
    if (Date.now() > end) throw new Error(`${what}: ${found}, not ${JSON.stringify(wanted)}`);
    await sleep(50);
  }
}
const dot = (side, end) => page.locator(`.dot[data-side="${side}"][data-end="${end}"]`);
/** "event filled", "state outline" or "state faded", by the colours that can be seen. */
const lookOf = (side, end) =>
  dot(side, end).evaluate((button) => {
    const { fill, stroke } = getComputedStyle(button.querySelector("path"));
    const probe = document.body.appendChild(document.createElement("i"));
    const kind = ["state", "stream", "event", "call"].find((name) => {
      probe.style.color = `var(--port-${name})`;
      return getComputedStyle(probe).color === stroke;
    });
    probe.remove();
    return `${kind} ${Number(getComputedStyle(button).opacity) < 1 ? "faded" : fill === stroke ? "filled" : "outline"}`;
  });
const looks = (...ends) => async () => Object.fromEntries(await Promise.all(ends.map(async (end) => [end, await lookOf("to", end)])));
const press = async (side, end) => {
  await dot(side, end).focus();
  await page.keyboard.press("Enter");
};
const link = async (from, to) => {
  await press("from", from);
  await press("to", to);
};
const typeOf = (side, end) => dot(side, end).locator("xpath=..").locator(".type-name").innerText();
const lineOf = (name) =>
  page.locator(`svg[aria-label="Links"] g[aria-label="${name}"] .line`).evaluate((line) => {
    const { strokeWidth, strokeDasharray } = getComputedStyle(line);
    return `${line.parentElement.dataset.kind} ${strokeWidth} ${strokeDasharray}`;
  });

try {
  while (!out.includes("Open http")) await sleep(100);
  browser = await chromium.launch({ channel: "msedge" });
  page = await (await browser.newContext({ viewport: { width: 1500, height: 950 }, colorScheme: "light" })).newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => errors.push(error.stack));
  await page.goto("http://localhost:7498");
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(out)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("navigation", { name: "Apps" }).waitFor();
  await page.goto("http://localhost:7498/apps/flow/");
  await page.getByRole("button", { name: "New flow" }).click();
  await page.getByPlaceholder("Name of the flow").fill("Ports");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Ports", exact: true }).waitFor();

  const palette = page.getByLabel("Palette");
  await expect("the built-in groups come first, in their order", async () => {
    const titles = await palette.locator("section > :first-child").allInnerTexts();
    return titles.map((title) => /[A-Z]\w+/i.exec(title)?.[0].toLowerCase()).slice(0, 5);
  }, ["logic", "values", "events", "time", "display"]);

  for (const name of ["Text box", "Send", "Not", "And", "Show", "Text to speech", "Speech to text"]) {
    await page.getByLabel("Find a node").fill(name);
    const item = palette.locator(".item > button:first-child").filter({ has: page.getByText(name, { exact: true }) });
    await item.click();
    await page.locator("section.node", { hasText: name }).first().waitFor();
  }
  await page.getByLabel("Find a node").fill("");
  await page.getByRole("button", { name: "Show all", exact: true }).click();

  // --- 1. Not linked ---
  const inputs = ["not.input", "and.input", "send.send", "textToSpeech.text", "show.input"];
  await expect("without links, each input is an outline in the colour of its kind", looks(...inputs), {
    "not.input": "state outline", "and.input": "state outline", "send.send": "call outline", "textToSpeech.text": "stream outline", "show.input": "state outline",
  });
  await expect("a combining input has another shape", async () => {
    const shapes = await Promise.all(["not.input", "show.input", "and.input"].map((end) => dot("to", end).locator("path").getAttribute("d")));
    return [shapes[0] === shapes[1], shapes[0] === shapes[2]];
  }, [true, false]);
  await expect("types have the names from the code", async () => [await typeOf("from", "textBox.text"), await typeOf("to", "textToSpeech.text"), await typeOf("to", "show.input")], ["string", "text", "$T"]);
  await page.screenshot({ path: `${here}/ports-1.png` });

  // --- 2. While a link is drawn ---
  await press("from", "textBox.entered");
  await expect("what fits an event has its colour, and the rest fades", looks(...inputs), {
    "not.input": "state faded", "and.input": "state faded", "send.send": "event filled", "textToSpeech.text": "stream faded", "show.input": "event filled",
  });
  await page.screenshot({ path: `${here}/ports-2.png` });
  await page.keyboard.press("Escape");
  await press("to", "show.input");
  await expect("from an input, the outputs that fit have their own colours", async () => [await lookOf("from", "textBox.text"), await lookOf("from", "textBox.entered"), await lookOf("from", "textToSpeech.audio")], ["state filled", "event filled", "stream faded"]);
  await page.keyboard.press("Escape");

  // --- Refused links ---
  const refused = page.getByRole("alert");
  for (const [from, to, wanted] of [
    ["textBox.text", "send.send", "Put the node On change between them"],
    ["textToSpeech.audio", "show.input", "A stream has no current value"],
    ["textBox.text", "textToSpeech.text", "continuous sequence"],
    ["textBox.text", "not.input", "Put the node Compare or Convert between them"],
    ["textBox.entered", "and.input", "an event is already over"],
  ]) {
    await link(from, to);
    await expect(`${from} to ${to} is refused with "${wanted}"`, async () => (await refused.innerText()).includes(wanted), true);
  }
  await page.screenshot({ path: `${here}/ports-refused.png` });
  await press("from", "textBox.text");
  await press("from", "not.output");
  await expect("two outputs cannot be linked", async () => (await refused.innerText()).includes("on the other side"), true);

  // --- 3. Linked ---
  await link("textBox.entered", "send.send");
  await link("textBox.entered", "show.input");
  await link("not.output", "and.input");
  await link("textToSpeech.audio", "speechToText.audio");
  await expect("a linked input is filled with the colour of its link", looks("send.send", "show.input", "and.input", "speechToText.audio", "not.input"), {
    "send.send": "event filled", "show.input": "event filled", "and.input": "state filled", "speechToText.audio": "stream filled", "not.input": "state outline",
  });
  await expect("the link has decided a type", () => typeOf("to", "show.input"), "string");
  await expect("a state has a thin line", () => lineOf("Not, output → And, input"), "state 2px none");
  await expect("an event has a dashed one", () => lineOf("Text box, entered → Send, send"), "event 2px 6px, 4px");
  await expect("a stream has a thick one", () => lineOf("Text to speech, audio → Speech to text, audio"), "stream 5px none");
  await link("textBox.text", "show.input");
  await expect("with links of two kinds, an input keeps its own colour", () => lookOf("to", "show.input"), "state filled");

  // With the pointer, and not only with the keyboard.
  await page.getByRole("button", { name: "Show all", exact: true }).click();
  const middle = async (place) => {
    const { x, y, width, height } = await place.boundingBox();
    return [x + width / 2, y + height / 2];
  };
  await page.mouse.move(...(await middle(dot("from", "and.output"))));
  await expect("a symbol stays in its place under the pointer", () => dot("from", "and.output").evaluate((button) => getComputedStyle(button).right), "-12px");
  await page.mouse.down();
  await page.mouse.move(...(await middle(dot("to", "not.input"))), { steps: 8 });
  await page.screenshot({ path: `${here}/ports-drag.png` });
  await page.mouse.up();
  await expect("a link can be dragged from one symbol to another", () => lookOf("to", "not.input"), "state filled");
  await page.screenshot({ path: `${here}/ports-3.png` });
  await page.emulateMedia({ colorScheme: "dark" });
  await sleep(400);
  await page.screenshot({ path: `${here}/ports-dark.png` });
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
