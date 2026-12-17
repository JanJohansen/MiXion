// A flow that agents use as a tool, and a flow that asks an agent several questions at once. With Pi and a
// pretended model. There is no internet, and the key of the model server must not be found anywhere else.
import { execSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "playwright-core";
import { divide } from "./parts.mjs";
import { here, root } from "./place.mjs";

const HOME = "http://localhost:7498";
const data = mkdtempSync(`${here}/data-`);
const KEY = "a-long-secret-key-for-this-test";
// Nothing answers at this proxy.
const NOWHERE = "http://127.0.0.1:9";
const env = {
  ...process.env,
  MIXION_KEYS: `${data}/keys`,
  HTTPS_PROXY: NOWHERE,
  https_proxy: NOWHERE,
  HTTP_PROXY: NOWHERE,
  http_proxy: NOWHERE,
  NO_PROXY: "127.0.0.1,localhost",
  no_proxy: "127.0.0.1,localhost",
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const errors = [];
const asked = [];
const elsewhere = new Set();
let log = "";
let page, mixion;
const part = divide(["tool", "ask", "restart"], (name) => page?.screenshot({ path: `${here}/failed-${name}.png` }));
const check = (name, isTrue, detail = "") => {
  console.log(isTrue ? "ok    " : "WRONG ", name, detail);
  if (!isTrue) process.exitCode = 1;
};
const textOf = (content) => (typeof content === "string" ? content : (content ?? []).map(({ text = "" }) => text).join(""));

/** Uses the tool if somebody writes "weather", and otherwise repeats the question. */
createServer(async (request, response) => {
  if (request.url === "/v1/models") {
    response.writeHead(200, { "content-type": "application/json" });
    return response.end(JSON.stringify({ data: [{ id: "tester", name: "Tester", context_length: 60000 }] }));
  }
  if (request.url !== "/v1/chat/completions") return response.writeHead(404).end();
  if (request.headers.authorization !== `Bearer ${KEY}`) return response.writeHead(401).end();
  let body = "";
  for await (const piece of request) body += piece;
  const { messages, tools = [] } = JSON.parse(body);
  const at = messages.findLastIndex(({ role }) => role === "user");
  const question = textOf(messages[at].content);
  const result = messages.slice(at + 1).findLast(({ role }) => role === "tool");
  asked.push({ question, tools: tools.map(({ function: { name, description } }) => ({ name, description })) });
  const send = (delta, finish_reason = null) =>
    response.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "tester", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  if (question.includes("weather") && !result) {
    send({ tool_calls: [{ index: 0, id: `call_${asked.length}`, type: "function", function: { name: "flow_weather", arguments: '{"text":"Aarhus"}' } }] });
    send({}, "tool_calls");
  } else {
    for (const word of (result ? `The tool said: ${textOf(result.content)}` : `Answer to ${question}`).match(/\S+\s*/g)) {
      send({ content: word });
      await sleep(60);
    }
    send({}, "stop");
  }
  response.end("data: [DONE]\n\n");
}).listen(7497, "127.0.0.1");

async function start() {
  mixion = spawn("bun", ["mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data], { cwd: root, env });
  mixion.text = "";
  for (const stream of [mixion.stdout, mixion.stderr]) stream.on("data", (piece) => ((mixion.text += piece), (log += piece)));
  while (!mixion.text.includes("Open http")) await sleep(100);
}
function kill() {
  try {
    execSync(process.platform === "win32" ? `taskkill /PID ${mixion.pid} /T /F` : `kill ${mixion.pid}`, { stdio: "ignore" });
  } catch {}
}

try {
  await start();
  const browser = await chromium.launch({ channel: "msedge" });
  page = await (await browser.newContext({ viewport: { width: 1400, height: 950 } })).newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => errors.push(error.stack));
  page.on("request", (request) => {
    const { protocol, hostname, host } = new URL(request.url());
    if (/^(http|ws)/.test(protocol) && !["localhost", "127.0.0.1"].includes(hostname)) elsewhere.add(host);
  });
  await page.goto(HOME);
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(mixion.text)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await sleep(500);
  await page.goto(`${HOME}/`);
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();
  const servers = page.locator('[data-plugin="models"]');
  await servers.getByRole("button", { name: /Approve/ }).click();
  await sleep(6000);
  if (!(await servers.locator("details").evaluate((element) => element.open))) await servers.locator("summary").click();
  for (const button of await servers.getByRole("button", { name: /^Remove (LM Studio|Ollama)$/ }).all()) await button.click();
  await servers.getByRole("button", { name: "Add another" }).click();
  await servers.locator("fieldset").last().getByLabel("New, Name").fill("Pretend");
  await page.getByLabel("Pretend, Address").fill("http://127.0.0.1:7497");
  await page.getByLabel("Pretend, Key", { exact: true }).fill(KEY);
  await servers.getByRole("button", { name: /^Save/ }).click();
  await sleep(4000);
  await page.locator('[data-plugin="pi"]').getByRole("button", { name: /Approve/ }).click();
  await sleep(5000);

  await page.goto(`${HOME}/apps/chat/`);
  await page.getByRole("heading", { name: "Welcome" }).waitFor();
  await sleep(1500);
  await page.getByLabel("Model").selectOption({ label: "Pretend: the first model it has" });
  await page.getByRole("button", { name: "Create" }).click();
  await sleep(1500);
  const chat = page.url();

  // --- The flow ---
  await page.goto(`${HOME}/apps/flow/`);
  await page.getByRole("button", { name: "New flow" }).click();
  await page.getByPlaceholder("Name of the flow").fill("House");
  await page.keyboard.press("Enter");
  const palette = page.getByLabel("Palette");
  await palette.waitFor();
  await sleep(1200);
  const nodes = page.locator("section.node");
  const add = async (search, name) => {
    const before = await nodes.evaluateAll((all) => all.map(({ dataset }) => dataset.node));
    await page.getByLabel("Find a node").fill(search);
    await sleep(250);
    await palette.locator(".item > button:first-child").filter({ hasText: name }).first().click();
    await sleep(300);
    const after = await nodes.evaluateAll((all) => all.map(({ dataset }) => dataset.node));
    return after.find((id) => !before.includes(id));
  };
  const tool = await add("Tool for agents", /Tool for agents/);
  const text = await add("Text", /^\s*Text\s*$/);
  const ask = await add("Ask an agent", /Ask an agent/);
  const show = await add("Show", /^\s*Show/);
  const agent = await add("Assistant", /Assistant/);
  check("the nodes are there", [tool, text, ask, show, agent].every(Boolean), [tool, text, ask, show, agent].join(" "));
  await page.getByRole("button", { name: "Show all", exact: true }).click();
  await sleep(300);
  const link = async (from, to) => {
    await page.locator(`.dot[data-side="from"][data-end="${from}"]`).focus();
    await page.keyboard.press("Enter");
    await page.locator(`.dot[data-side="to"][data-end="${to}"]`).focus();
    await page.keyboard.press("Enter");
    await sleep(200);
  };
  const side = page.getByLabel("Selected");
  const choose = async (id) => {
    await page.locator(`[data-node="${id}"] header`).click();
    await sleep(250);
  };
  await choose(tool);
  await side.getByLabel("name", { exact: true }).fill("Weather");
  await page.keyboard.press("Tab");
  await side.getByLabel("description", { exact: true }).fill("The weather in a town. Write its name");
  await page.keyboard.press("Tab");
  await choose(text);
  await side.getByLabel("text", { exact: true }).first().fill("It will rain");
  await page.keyboard.press("Tab");
  await link(`${tool}.used`, `${text}.send`);
  await link(`${text}.sent`, `${tool}.answer`);
  await link(`${agent}.agent`, `${ask}.agent`);
  await link(`${ask}.answer`, `${show}.input`);
  await page.getByRole("button", { name: "Deploy" }).click();
  await sleep(2500);
  const problems = await page.locator(".problem").allInnerTexts();
  check("the flow has no problems", problems.length === 0, problems.join(" | "));
  await page.screenshot({ path: `${here}/flowtools-flow.png` });

  // --- An agent asks the flow ---
  await part("tool", async () => {
    await page.goto(chat);
    await sleep(1000);
    await page.getByLabel("Message").fill("How is the weather?");
    await page.keyboard.press("Enter");
    await page.getByText("The tool said: It will rain").waitFor();
    const given = asked.at(-1).tools.find(({ name }) => name === "flow_weather");
    check("the model reads what the tool is for", given?.description === "The weather in a town. Write its name", JSON.stringify(given));
    check("Chat shows what was done", (await page.locator(".tool summary").allInnerTexts()).join().includes('Use Weather: "Aarhus"'), (await page.locator(".tool summary").allInnerTexts()).join());
    await page.screenshot({ path: `${here}/flowtools-chat.png` });
  });

  // --- The flow asks the agent ---
  await part("ask", async () => {
    await page.goto(`${HOME}/apps/flow/`);
    await nodes.first().waitFor();
    await sleep(1000);
    await choose(ask);
    const before = asked.length;
    const field = side.locator("h4", { hasText: "ask" }).locator("..");
    for (const question of ["one", "two", "three"]) {
      await field.getByRole("textbox").first().fill(question);
      await field.getByRole("button", { name: "Call" }).click();
      await sleep(60);
    }
    await page.locator(`[data-node="${show}"]`).getByText("Answer to three").first().waitFor();
    check("the questions are answered in order", asked.slice(before).map(({ question }) => question).join() === "one,two,three", asked.slice(before).map(({ question }) => question).join());
    await page.screenshot({ path: `${here}/flowtools-ask.png` });
    await page.goto(`${HOME}/apps/chat/`);
    await sleep(1500);
    const list = (await page.locator(".list").innerText()).replace(/\s+/g, " ");
    check("their conversations are one group", /\(3\)/.test(list), list);
    await page.screenshot({ path: `${here}/flowtools-group.png` });
  });

  // --- After a restart ---
  await part("restart", async () => {
    await sleep(2500);
    kill();
    await sleep(1500);
    await start();
    await sleep(8000);
    await page.goto(chat);
    await page.reload();
    await sleep(1500);
    const answers = page.getByText("The tool said: It will rain");
    const before = await answers.count();
    await page.getByLabel("Message").fill("And the weather now?");
    await page.keyboard.press("Enter");
    await answers.nth(before).waitFor();
    check("after a restart, the tool is there", true);
  });

  // --- Keys, and the internet ---
  const files = readdirSync(data, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile())
    .map(({ parentPath, name }) => `${parentPath}/${name}`.replaceAll("\\", "/"));
  const withKey = files.filter((file) => {
    try {
      return readFileSync(file).includes(KEY);
    } catch {
      return false; // Somebody is using it.
    }
  });
  const places = withKey.map((file) => file.slice(data.length));
  check("the key is only in the settings", places.length === 1 && /settings/.test(places[0]), places.join());
  check("the key is not in the log", !log.includes(KEY));
  check("the browser asks nobody else", elsewhere.size === 0, [...elsewhere].join());
  check("no page errors", errors.length === 0, errors.join("\n"));
  console.log("told by MiXion:", mixion.text.split("\n").filter((line) => /\[(pi|chat|flow|mcp)\]/.test(line)).join(" / ") || "nothing");
} catch (error) {
  console.log("FAILED", error.message, mixion?.text.slice(-1800));
  process.exitCode = 1;
  await page?.screenshot({ path: `${here}/failed.png` });
} finally {
  await page?.context().browser()?.close();
  kill();
  await sleep(1500);
  rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  process.exit();
}
