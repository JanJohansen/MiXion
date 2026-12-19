// Data from an earlier version, opened with the one that is here.
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { here, root } from "./place.mjs";
const data = mkdtempSync(here + "/data-"), errors = []; let out = "", browser, page, p, lamp; const asked = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), ok = (...t) => console.log("ok  ", ...t);
const env = { ...process.env, MIXION_KEYS: data + "/keys" };
const start = async (root) => { out = ""; p = spawn("bun", ["mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data], { cwd: root, env }); p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d)); while (!out.includes("Open http")) { if (p.exitCode !== null) throw new Error("MiXion has stopped"); await sleep(100); } };
const kill = (q) => { try { execSync(`taskkill /PID ${q.pid} /T /F`, { stdio: "ignore" }); } catch {} };
const textOf = (c) => typeof c === "string" ? c : (c ?? []).map((x) => x.text ?? "").join("");
const DICE = `import { Type } from "typebox";
export default function (pi) {
  pi.registerTool({ name: "dice", label: "Dice", description: "Roll a dice", parameters: Type.Object({}),
    execute: async (_i, _a, _s, _u, ctx) => ({ content: [{ type: "text", text: "It rolled 4 of " + (await ctx.ui.select("How many sides?", ["6", "20"])) }], details: undefined }) });
}`;
/** What the model does next: steps of tools, then a text. */
function next(messages, system) {
  const at = messages.findLastIndex((m) => m.role === "user"), q = textOf(messages[at].content), done = messages.slice(at + 1).filter((m) => m.role === "tool"), last = textOf(done.at(-1)?.content), i = done.length;
  const config = /Your configuration is in (.+):\n/.exec(system)?.[1];
  if (q.includes("light")) return [["mixion_find", { words: "garden lamp" }], ["mixion_set", { object: "example-garden/lamp", name: "on", value: "True" }]][i] ?? "The garden lamp is on.";
  if (q.includes("note")) return [["bash", { command: "echo hello > note.txt && env | grep -c MIXION_; pi --version" }]][i] ?? "The command said: " + last;
  if (q.includes("extend")) return [["write", { path: config + "/extensions/dice.ts", content: DICE }], ["pi_check_config", {}]][i] ?? last;
  if (q.includes("roll")) return [["dice", {}]][i] ?? last;
  return `I remember ${messages.filter((m) => m.role === "user").length} questions.`;
}
createServer(async (q, r) => {
  const json = (v, s = 200) => { r.writeHead(s, { "content-type": "application/json" }); r.end(JSON.stringify(v)); };
  if (q.url === "/v1/models") return json({ data: [{ id: "tester", name: "Tester", context_length: 60000 }] });
  if (q.url !== "/v1/chat/completions") return json({}, 404);
  let body = ""; for await (const c of q) body += c; const request = JSON.parse(body); asked.push(request);
  const system = request.messages.filter((m) => m.role === "system" || m.role === "developer").map((m) => textOf(m.content)).join("\n");
  const step = next(request.messages, system), send = (delta, finish_reason = null, rest = {}) => r.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "tester", choices: [{ index: 0, delta, finish_reason }], ...rest })}\n\n`);
  if (typeof step === "string") { for (const w of step.match(/\S+\s*/g)) { send({ content: w }); await sleep(30); } send({}, "stop", { usage: { prompt_tokens: 900, completion_tokens: 20 } }); }
  else { send({ content: "Let me see. " }); send({ tool_calls: [{ index: 0, id: "call_" + asked.length, type: "function", function: { name: step[0], arguments: JSON.stringify(step[1]) } }] }); send({}, "tool_calls"); }
  r.end("data: [DONE]\n\n");
}).listen(7497, "127.0.0.1");
try {
  const OLD = here + "/old", NEW = root; // "node copy.mjs <version> old" makes the first.
  await start(OLD); browser = await chromium.launch({ channel: "msedge" }); page = await (await browser.newContext({ viewport: { width: 1200, height: 1000 }, colorScheme: "dark" })).newPage(); page.setDefaultTimeout(15000); page.on("pageerror", (e) => errors.push(e.stack)); page.on("dialog", (d) => d.accept());
  const admin = async () => { await page.goto("http://localhost:7498/"); await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click(); await sleep(1000); };
  await page.goto("http://localhost:7498"); await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(out)[1]); await page.getByRole("button", { name: "Continue" }).click(); await sleep(500); await admin();
  const card = page.locator('[data-plugin="models"]'); await card.getByRole("button", { name: /Approve/ }).click(); await sleep(6000);
  if (!(await card.locator("details").evaluate((e) => e.open))) await card.locator("summary").click(); await sleep(200);
  for (const b of await card.getByRole("button", { name: /^Remove (LM Studio|Ollama)$/ }).all()) await b.click();
  await card.getByRole("button", { name: "Add another" }).click(); await card.locator("fieldset").last().getByLabel("New, Name").fill("Pretend"); await page.getByLabel("Pretend, Address").fill("http://127.0.0.1:7497"); await card.getByRole("button", { name: /^Save/ }).click(); await sleep(4000);
  ok("old version has Pi:", await page.locator('[data-plugin="pi"]').count());
  const ask = async (t) => { await page.getByLabel("Message").fill(t); await page.keyboard.press("Enter"); };
  await page.goto("http://localhost:7498/apps/chat/"); await page.getByRole("heading", { name: "Welcome" }).waitFor(); await sleep(1500); await page.getByLabel("Model").selectOption({ label: "Pretend: the first model it has" }); await page.getByRole("button", { name: "Create" }).click(); await ask("First question"); await page.getByText("I remember 1 questions").waitFor(); const session = page.url(); ok("old conversation", session.split("#")[1]);
  await sleep(2500); kill(p); await sleep(2000); await start(NEW); await sleep(8000);
  await page.goto(session); await page.reload(); await sleep(2000); ok("still there:", (await page.locator(".message").allInnerTexts()).join(" | ")); await ask("Second question"); await page.getByText("I remember 2 questions").waitFor(); ok("and goes on");
  const agent = page.locator(".side a.item").filter({ hasText: "Assistant" }).last(); await agent.click(); await sleep(1000); ok("without Pi, nothing new is shown:", await page.getByText("What it may do").count());
  await admin(); await page.getByRole("link", { name: /Devices/ }).click(); await sleep(1000); ok("Chat may:", (await page.locator("body").innerText()).split("\n").filter((l) => /programs use files/.test(l)).join(" / "));
  await admin(); await page.locator('[data-plugin="pi"]').getByRole("button", { name: /Approve/ }).click(); await sleep(6000);
  await page.goto(session); await sleep(1500); await agent.click(); await sleep(1000); ok("the old agent may:", await page.getByLabel("Things in MiXion").inputValue(), "/", await page.getByLabel("Files and commands").inputValue());
  await page.goto("http://localhost:7498/apps/chat/#/new"); await sleep(800); await ask("Third"); await page.getByText("I remember 1 questions").waitFor(); ok("it still uses the simplest harness:", page.url().split("#")[1]);
  await agent.click(); await sleep(800); await page.getByLabel("Things in MiXion").selectOption("read"); await page.getByRole("button", { name: "Save" }).click(); await sleep(800); await page.goto("http://localhost:7498/apps/chat/#/new"); await sleep(500); await ask("Fourth"); await page.getByText("I remember 1 questions").waitFor(); ok("with rules it uses Pi:", page.url().split("#")[1]);
  await page.goto(session); await sleep(800); await ask("Fifth"); await page.locator(".failed").waitFor(); ok("the old conversation with Basic now says:", (await page.locator(".failed .problem").innerText()));
  ok("log:", out.split("\n").slice(8).filter(Boolean).join(" / "));
} catch (e) { console.log("FAILED", e.message, out.slice(-1800)); await page?.screenshot({ path: here + "/failed.png" }); }
finally { console.log("page errors:", errors); await browser?.close(); kill(p); await sleep(1500); try { rmSync(data, { recursive: true, force: true }); } catch {} process.exit(); }
