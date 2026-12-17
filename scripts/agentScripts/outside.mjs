// A program outside MiXion that uses the things in it over MCP: Pi, started by itself, as Claude Code would be.
// Its model is pretended, unless MODEL_URL is given.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { divide } from "./parts.mjs";
import { here, root } from "./place.mjs";

const part = divide(["asking", "token"], (name) => stage.page.screenshot({ path: `${here}/failed-${name}.png` }));
const isReal = Boolean(process.env.MODEL_URL);
const PRETENDED = 7497;
const MCP_PORT = "7496"; // Not the usual one, which may be in use.
const textOf = (content) => (typeof content === "string" ? content : (content ?? []).map(({ text }) => text ?? "").join(""));

/** What the pretended model does: it finds the lamp, sets it, and says what it was told. */
function next(messages) {
  const at = messages.findLastIndex(({ role }) => role === "user");
  const results = messages.slice(at + 1).filter(({ role }) => role === "tool");
  const steps = [
    ["mcp__mixion__mixion_find", { words: "garden lamp" }],
    ["mcp__mixion__mixion_set", { object: "example-garden/lamp", name: "on", value: "True" }],
  ];
  return steps[results.length] ?? `I was told: ${textOf(results.at(-1).content)}`;
}
if (!isReal) {
  process.env.MODEL_URL = `http://127.0.0.1:${PRETENDED}`;
  createServer(async (request, response) => {
    if (request.url !== "/v1/chat/completions") return response.end(JSON.stringify({ data: [{ id: "tester" }] }));
    let body = "";
    for await (const piece of request) body += piece;
    const step = next(JSON.parse(body).messages);
    const send = (delta, finish_reason = null) =>
      response.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "tester", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    if (typeof step === "string") send({ content: step });
    else send({ tool_calls: [{ index: 0, id: `call_${Date.now()}`, type: "function", function: { name: step[0], arguments: JSON.stringify(step[1]) } }] });
    send({}, typeof step === "string" ? "stop" : "tool_calls");
    response.end("data: [DONE]\n\n");
  }).listen(PRETENDED, "127.0.0.1");
}
// After the server, which it looks for at once.
const stage = await import("./stage.mjs");
const { CHAT, data, play, restart, sleep } = stage;
const ok = (...texts) => console.log("ok  ", ...texts);

const home = `${data}/outside-pi`;
const pi = `${root}/connectors/pi/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js`;
const env = { ...process.env, PI_CODING_AGENT_DIR: home, PI_OFFLINE: "1" };
let model = "";
/** What Pi has in its settings is what the page says, with the tools shown to the model at once. */
async function connect(json) {
  mkdirSync(home, { recursive: true });
  const settings = JSON.parse(json);
  settings.mcpServers.mixion.exposure = "direct";
  writeFileSync(`${home}/mcp.json`, JSON.stringify(settings));
  const { data: models } = await (await fetch(`${process.env.MODEL_URL}/v1/models`)).json();
  model = models[0].id;
  const provider = { baseUrl: `${process.env.MODEL_URL}/v1`, api: "openai-completions", apiKey: "none", models: [{ id: model }] };
  writeFileSync(`${home}/models.json`, JSON.stringify({ providers: { test: provider } }));
  const { stdout, stderr } = spawnSync("node", [pi, "mcp", "list"], { cwd: home, env, encoding: "utf8" });
  return `${stdout}${stderr}`.replace(/\s+/g, " ").slice(0, 400);
}
function startPi(text) {
  const child = spawn("node", [pi, "--print", "--no-session", "--no-builtin-tools", "--model", `test/${model}`, text], { cwd: home, env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (piece) => (out += piece));
  return { child, done: new Promise((resolve) => child.on("close", () => resolve(out.trim()))) };
}
const lamp = () => stage.lamp.text.trim().split("\n").at(-1);
const QUESTION = "Turn on the garden lamp with the tools of mixion. Answer in one sentence.";

await play(async () => {
  const { page } = stage;
  page.on("dialog", (dialog) => dialog.accept());
  const picture = (name) => page.screenshot({ path: `${here}/outside-${name}.png`, fullPage: true });
  const open = async (place) => {
    await page.goto(`${CHAT}#/${place}`);
    await sleep(700);
  };
  const things = page.getByLabel("Things in MiXion");

  await open("outside");
  ok("before it is approved:", await page.locator("main .warn").innerText(), "| can create:", await page.getByRole("button", { name: "Create" }).isEnabled());
  await page.goto("http://localhost:7498/");
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();
  const card = page.locator('[data-plugin="mcp"]');
  ok("approval says:", (await card.innerText()).replace(/\s+/g, " "));
  await card.getByRole("button", { name: /Approve/ }).click();
  await sleep(4000);
  if (!(await card.locator("details").evaluate((element) => element.open))) await card.locator("summary").click();
  await card.getByLabel("Port").fill(MCP_PORT);
  await card.getByRole("button", { name: /^Save/ }).click();
  await sleep(4000);

  await open("outside");
  await page.getByLabel("Name").fill("Pi outside");
  ok("from the start:", await things.inputValue());
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("heading", { name: "Connect the program" }).waitFor();
  const [command, json] = await page.locator("pre").allInnerTexts();
  ok("to paste:", command.replace(/mixion_\S+"/, "<token>"));
  await picture("token");
  const program = page.url();
  ok("pi mcp list:", await connect(json));

  // --- It may only read, until somebody says yes ---
  await part("asking", async () => {
    ok("reading only:", await startPi(QUESTION).done, "| lamp:", lamp());
    await things.selectOption("ask");
    await sleep(500);
    const asking = startPi(QUESTION);
    const request = page.locator(".request");
    await request.waitFor({ timeout: 120_000 });
    ok("asks:", (await request.innerText()).replace(/\s+/g, " "), "| in the list:", (await page.locator(".side section").nth(1).innerText()).replace(/\s+/g, " "));
    await picture("asks");
    await sleep(70_000); // Programs give up after a minute, unless they hear something.
    await request.getByRole("button", { name: "Yes", exact: true }).click();
    ok("after a yes:", await asking.done, "| lamp:", lamp());

    const leaving = startPi(QUESTION);
    await request.waitFor({ timeout: 120_000 });
    leaving.child.kill();
    await request.waitFor({ state: "detached" });
    ok("when the program ends, nobody is asked any more");

    await open("new");
    await page.goto(program);
    await sleep(700);
    ok("the token is shown again:", await page.getByRole("heading", { name: "Connect the program" }).count());
    await page.locator(".tool").first().locator("summary").click();
    ok("what it has done:", (await page.locator(".tool summary").allInnerTexts()).join(" | "));
    await picture("uses");
    await page.setViewportSize({ width: 390, height: 800 });
    await picture("small");
    await page.setViewportSize({ width: 1200, height: 1000 });
  });

  // --- A restart, and another token ---
  await part("token", async () => {
    await page.goto(program);
    await sleep(700);
    await things.selectOption("use");
    await sleep(2500); // Until the hub has saved it.
    await restart();
    ok("after a restart:", await startPi(QUESTION).done, "| things:", await things.inputValue());
    await page.getByRole("button", { name: "New token" }).click();
    await page.getByRole("heading", { name: "Connect the program" }).waitFor();
    const list = () => spawnSync("node", [pi, "mcp", "list"], { cwd: home, env, encoding: "utf8" }).stdout.replace(/\s+/g, " ").slice(0, 300);
    ok("with the old token:", list());
    await connect((await page.locator("pre").allInnerTexts())[1]);
    ok("with the new token:", list());
    await page.getByRole("button", { name: "Remove" }).click();
    await sleep(1000);
    ok("after it is removed:", list(), "| in the list:", (await page.locator(".side section").nth(1).innerText()).replace(/\s+/g, " "));
  });
});
