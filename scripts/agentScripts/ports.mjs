// Ports and links in the flow editor: the groups of the palette, the symbols and their colours, what the popup of a
// port tells, what a refused link tells, how much is received for values that change all the time, and where the
// description of an object is shown.
import { execSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { chromium } from "playwright-core";
import { here, root } from "./place.mjs";

const data = mkdtempSync(`${here}/data-`);
const errors = [];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
let out = "";
let browser, page, counters;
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
const row = (side, end) => dot(side, end).locator("xpath=..");
/** The last line of the popup, which has the kind and the type. */
const popupOf = async (side, end) => (await row(side, end).getAttribute("title")).split("\n").at(-1);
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
  await expect("the popup of a port has its kind and its type", async () => [await popupOf("from", "textBox.text"), await popupOf("to", "textToSpeech.text"), await popupOf("to", "show.input")], [
    "text: state output, string", "text: stream input, text", "input: state input, $T, decided by links",
  ]);
  await expect("the node itself does not have the types", async () => /string|boolean|\$T/.test((await page.locator("section.node").allInnerTexts()).join(" ")), false);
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
  await expect("the link has decided a type", () => popupOf("to", "show.input"), "input: state input, string");
  await expect("a state has a thin line", () => lineOf("Not, output → And, input"), "state 2px none");
  await expect("an event has a dashed one", () => lineOf("Text box, entered → Send, send"), "event 2px 6px, 4px");
  await expect("a stream has a thick one", () => lineOf("Text to speech, audio → Speech to text, audio"), "stream 5px none");
  await link("textBox.text", "show.input");
  await expect("with links of two kinds, an input keeps its own colour", () => lookOf("to", "show.input"), "state filled");

  // --- Call outputs ---
  const add = async (name) => {
    await page.getByLabel("Find a node").fill(name);
    await palette.locator(".item > button:first-child").filter({ has: page.getByText(name, { exact: true }) }).first().click();
    await sleep(250);
  };
  for (const name of ["Tool", "Text"]) await add(name);
  await page.getByLabel("Find a node").fill("");
  await page.getByRole("button", { name: "Show all", exact: true }).click();
  await expect("a call output is a square without a tip", async () => {
    const shapes = await Promise.all([dot("from", "tool.run"), dot("to", "text.send")].map((place) => place.locator("path").getAttribute("d")));
    return shapes.map((shape) => /-10/.test(shape));
  }, [false, true]);
  await expect("the popup has the arguments and the result", async () => [await popupOf("from", "tool.run"), await popupOf("to", "text.send")], [
    "run: call output, { text: string } → { text?: string }", "Send: call input, nothing → { text?: string }",
  ]);
  await press("from", "tool.run");
  await expect("what fits a call output are calls, and no other inputs", looks("text.send", "send.send", "show.input", "and.input"), {
    "text.send": "call filled", "send.send": "call filled", "show.input": "state faded", "and.input": "state faded",
  });
  await page.keyboard.press("Escape");
  await link("tool.run", "text.send");
  await expect("a call has a double line", () => lineOf("Tool, run → Text, send"), "call 6px none");
  await expect("with the background in the middle", () => page.locator('g[aria-label="Tool, run → Text, send"] .gap').evaluate((gap) => getComputedStyle(gap).strokeWidth), "2.5px");
  await link("tool.used", "text.send");
  await expect("with an event too, a call keeps its own colour", () => lookOf("to", "text.send"), "call filled");
  await link("tool.run", "not.input");
  await expect("a call output cannot be linked to an input", async () => (await refused.innerText()).includes("an input cannot return a result"), true);

  // A script with both, in the form.
  await page.getByRole("button", { name: "New script" }).click();
  const form = page.getByRole("dialog");
  await form.getByPlaceholder("Average").fill("Forecast");
  await form.getByRole("button", { name: "Add a call", exact: true }).click();
  await form.getByLabel("Name of call 1", { exact: true }).fill("tell");
  await form.getByRole("button", { name: "Add an argument" }).first().click();
  await form.getByLabel("Name of argument 1 of call 1", { exact: true }).fill("text");
  await form.getByLabel("Type of argument 1 of call 1", { exact: true }).selectOption("string");
  await form.getByRole("button", { name: "Add a result" }).first().click();
  await form.getByLabel("Name of result 1 of call 1", { exact: true }).fill("text");
  await form.getByLabel("Type of result 1 of call 1", { exact: true }).selectOption("string");
  await form.getByLabel("Time limit of call 1, in seconds").fill("90");
  await form.getByRole("button", { name: "Add a call output" }).click();
  await form.getByLabel("Name of call output 1", { exact: true }).fill("ask");
  await form.getByRole("button", { name: "Add a result" }).last().click();
  await form.getByLabel("Name of result 1 of call output 1", { exact: true }).fill("count");
  await page.screenshot({ path: `${here}/ports-script.png` });
  await form.getByRole("button", { name: "Save" }).click();
  await expect("a script has the call with its result", () => popupOf("to", "forecast.tell"), "tell: call input, { text: string } → { text: string }");
  await expect("and the call output", () => popupOf("from", "forecast.ask"), "ask: call output, nothing → { count: number }");
  await link("tool.run", "forecast.tell");
  await expect("a new link from a call output replaces the one before", async () => [
    await page.locator('g[aria-label="Tool, run → Text, send"]').count(), await page.locator('g[aria-label^="Tool, run → "]').count(),
  ], [0, 1]);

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

  // --- Values that change all the time ---
  counters = spawn("bun", ["scripts/agentScripts/counters.ts"], { cwd: root, env: { ...process.env, MIXION_KEYS: `${data}/keys`, MIXION_URL: "ws://127.0.0.1:7499" } });
  await page.goto("http://localhost:7498/");
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();
  await page.getByRole("link", { name: /Clients/ }).click();
  await page.getByRole("button", { name: "Approve", exact: true }).first().click();
  /** How many values came for each port, and how many characters. */
  let received = {};
  page.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => {
    if (typeof payload !== "string") return;
    const [, port] = /"port":"(?:outs|ins)\.(fast|lines|essay|input)"/.exec(payload) ?? [];
    if (!port || !/"op":"(value|patch|event)"/.test(payload)) return;
    received[port] ??= { times: 0, size: 0 };
    received[port].times++;
    received[port].size += payload.length;
  }));
  await page.goto("http://localhost:7498/apps/flow/");
  await page.getByRole("button", { name: "New flow" }).click();
  await page.getByPlaceholder("Name of the flow").fill("Counters");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Counters", exact: true }).waitFor();
  await page.getByLabel("Find a node").fill("Counters");
  const item = palette.locator(".item > button:first-child").filter({ hasText: "Counters" });
  await expect("the palette has the description of the object", async () => (await item.getAttribute("title")).split("\n")[0], "Three numbers and texts for a test");
  await item.click();
  await page.getByLabel("Selected").getByText("Three numbers and texts for a test").waitFor();
  // Nothing is selected, since the right pane shows all values of a node that is.
  await page.mouse.click(330, 900);
  await dot("from", "counters.fast").waitFor();
  const during = async (ms = 3000) => {
    await sleep(700); // What was on its way before.
    received = {};
    await sleep(ms);
    console.log("     ", JSON.stringify(received));
    return received;
  };
  const isBetween = (value = { times: 0 }, least, most) => value.times >= least && value.times <= most;
  const check = (what, isTrue) => {
    if (!isTrue) throw new Error(what);
    console.log("ok  ", what);
  };
  let got = await during();
  check("a value that changes 100 times a second comes about twice a second", isBetween(got.fast, 4, 8));
  check("a list and a long text do not come by themselves", !got.lines && !got.essay);
  await expect("and are shown as …", async () => [await row("from", "counters.lines").locator(".value").innerText(), await row("from", "counters.essay").locator(".value").innerText()], ["…", "…"]);
  await row("from", "counters.fast").locator(".name").hover();
  got = await during();
  check("it comes about 10 times a second under the mouse", isBetween(got.fast, 20, 34));
  await row("from", "counters.lines").locator(".name").hover();
  await expect("a list comes under the mouse", () => row("from", "counters.lines").locator(".value").innerText(), "200 entries");
  await row("from", "counters.essay").locator(".name").hover();
  await expect("and so does a long text", async () => /^\d+ and so on/.test(await row("from", "counters.essay").locator(".value").innerText()), true);
  await page.screenshot({ path: `${here}/ports-values.png` });
  await page.mouse.move(330, 900);
  for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "Zoom out" }).click();
  got = await during(2000);
  check("nothing comes when the values are too small to read", Object.keys(got).length === 0);
  await page.getByRole("button", { name: "Show all", exact: true }).click();
  got = await during(2000);
  check("it comes again when they can be read", isBetween(got.fast, 2, 6));
  await page.mouse.move(330, 850);
  await page.mouse.down();
  await page.mouse.move(330, 60, { steps: 5 });
  await page.mouse.up();
  await page.mouse.move(330, 850);
  await page.mouse.down();
  await page.mouse.move(330, 60, { steps: 5 });
  await page.mouse.up();
  got = await during(2000);
  check("nothing comes for a node that is out of view", Object.keys(got).length === 0);

  // --- A log, which receives every entry ---
  await page.getByRole("button", { name: "Show all", exact: true }).click();
  await page.getByLabel("Find a node").fill("Log");
  await palette.locator(".item > button:first-child").filter({ hasText: /^\s*Log/ }).click();
  await link("counters.fast", "log.input");
  await page.getByRole("button", { name: "Deploy", exact: true }).click();
  await page.getByRole("button", { name: "Show all", exact: true }).click();
  await page.mouse.click(330, 900); // The right pane has a log too, of a node that is selected.
  const entries = page.locator("section.node").getByLabel("Log").locator("li");
  const hasMany = async () => (await entries.count()) > 20;
  await expect("a log shows its entries", hasMany, true);
  for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "Zoom out" }).click();
  await expect("a log that is too small to read tells it", () => page.getByText("Zoom in to see the entries.").count(), 1);
  got = await during(1000);
  check("and receives no entries", !got.input);
  await page.getByRole("button", { name: "Show all", exact: true }).click();
  await expect("the earlier entries come back", hasMany, true);
  got = await during(1000);
  check("and all new ones come too", isBetween(got.input, 50, 130));
  await page.screenshot({ path: `${here}/ports-log.png` });

  // --- The description of an object in the Explorer ---
  await page.goto("http://localhost:7498/apps/explorer/");
  await page.getByLabel("Search").fill("texts for a test");
  await page.getByRole("link", { name: "Counters" }).first().click();
  await page.locator(".meta-strip").getByText("Three numbers and texts for a test").waitFor();
  console.log("ok   the Explorer finds an object by its description, and shows it");
  await page.screenshot({ path: `${here}/ports-explorer.png` });
} catch (error) {
  console.log("FAILED", error.message, out.slice(-300));
  await page?.screenshot({ path: `${here}/failed.png` });
  process.exitCode = 1;
} finally {
  console.log("page errors:", errors);
  await browser?.close();
  counters?.kill();
  execSync(process.platform === "win32" ? `taskkill /PID ${mixion.pid} /T /F` : `kill ${mixion.pid}`, { stdio: "ignore" });
  await sleep(1000);
  rmSync(data, { recursive: true, force: true, maxRetries: 5 });
}
