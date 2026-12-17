import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { divide } from "./parts.mjs";
import { here, root } from "./place.mjs";
const data = mkdtempSync(here + "/data-"), errors = []; let out = "", browser, page, p, lamp; const asked = [];
const part = divide(["tools", "extend", "restart", "trust"], (name) => page?.screenshot({ path: `${here}/failed-${name}.png` }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), ok = (...t) => console.log("ok  ", ...t);
const env = { ...process.env, MIXION_KEYS: data + "/keys" };
const start = async () => { out = ""; p = spawn("bun", ["mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data], { cwd: root, env }); p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d)); while (!out.includes("Open http")) await sleep(100); };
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
  await start(); browser = await chromium.launch({ channel: "msedge" }); page = await (await browser.newContext({ viewport: { width: 1200, height: 1000 }, colorScheme: "dark" })).newPage(); page.setDefaultTimeout(15000); page.on("pageerror", (e) => errors.push(e.stack)); page.on("dialog", (d) => d.accept());
  const admin = async () => { await page.goto("http://localhost:7498/"); await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click(); };
  await page.goto("http://localhost:7498"); await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(out)[1]); await page.getByRole("button", { name: "Continue" }).click(); await sleep(500); await admin();
  const card = page.locator('[data-plugin="models"]'); await card.getByRole("button", { name: /Approve/ }).click(); await sleep(6000);
  if (!(await card.locator("details").evaluate((e) => e.open))) await card.locator("summary").click(); await sleep(200);
  for (const b of await card.getByRole("button", { name: /^Remove (LM Studio|Ollama)$/ }).all()) await b.click();
  await card.getByRole("button", { name: "Add another" }).click(); const box = card.locator("fieldset").last(); await box.getByLabel("New, Name").fill("Pretend"); await page.getByLabel("Pretend, Address").fill("http://127.0.0.1:7497"); await card.getByRole("button", { name: /^Save/ }).click(); await sleep(4000);
  const pi = page.locator('[data-plugin="pi"]'); await pi.scrollIntoViewIfNeeded(); ok("approval says:", (await pi.innerText()).replace(/\s+/g, " ")); await page.screenshot({ path: here + "/p0.png" }); await pi.getByRole("button", { name: /Approve/ }).click(); await sleep(5000); ok("after approval:", (await pi.innerText()).replace(/\s+/g, " ").slice(0, 260));
  lamp = spawn("bun", ["examples/lamp.ts", "Garden"], { cwd: root, env: { ...env, MIXION_URL: "ws://127.0.0.1:7499" } }); let lampOut = ""; lamp.stdout.on("data", (d) => (lampOut += d)); await sleep(2500);
  await page.getByRole("link", { name: /Devices/ }).click(); await sleep(1000); await page.getByRole("button", { name: "Approve", exact: true }).first().click(); await sleep(1500); ok("lamp:", lampOut.replace(/\s+/g, " "));
  await page.goto("http://localhost:7498/apps/chat/"); await page.getByRole("heading", { name: "Welcome" }).waitFor(); await sleep(1500); await page.screenshot({ path: here + "/p1.png", fullPage: true }); ok("things:", await page.getByLabel("Things in MiXion").inputValue(), "| files:", await page.getByLabel("Files and commands").inputValue());
  await page.getByLabel("Model").selectOption({ label: "Pretend: the first model it has" }); await page.getByRole("button", { name: "Create" }).click(); const ask = async (t) => { await page.getByLabel("Message").fill(t); await page.keyboard.press("Enter"); };
  const req = page.locator(".request"); await ask("Hello"); await page.getByText("I remember 1 questions.").waitFor(); const session = page.url();

  await part("tools", async () => {
    await ask("Turn on the light"); await page.getByText("The garden lamp is on.").waitFor(); ok("the lamp says:", lampOut.trim().split("\n").at(-1), "| session", page.url().split("#")[1]); ok("uses:", (await page.locator(".tool summary").allInnerTexts()).join(" | ")); await page.locator(".tool").nth(1).locator("summary").click(); await page.screenshot({ path: here + "/p2.png" });
    await ask("Write a note"); await req.waitFor(); ok("asks:", (await req.innerText()).replace(/\s+/g, " "), "| list:", (await page.locator(".list .item small").first().innerText())); await page.screenshot({ path: here + "/p3.png" });
    await req.getByRole("button", { name: "No", exact: true }).click(); await page.getByText("The command said: A person said no").waitFor(); ok("a no is told");
    await ask("Write a note, please"); await req.getByRole("button", { name: "Yes" }).click(); await page.getByText("The command said:").nth(1).waitFor(); await sleep(400); ok("after a yes:", (await page.locator(".assistant").last().innerText()).replace(/\s+/g, " ")); const works = data + "/plugins/pi/work"; ok("its folder:", readdirSync(works).join(), existsSync(`${works}/${readdirSync(works)[0]}/note.txt`));
  });

  await part("extend", async () => {
    await ask("Please extend yourself with a dice"); await req.waitFor(); ok("asks:", (await req.locator("b").innerText()).slice(-40)); await page.screenshot({ path: here + "/p4.png" }); await req.getByRole("button", { name: "Yes" }).click(); await page.getByText("Everything can be read").last().waitFor();
    await ask("Please roll"); await req.getByText("Use dice?").waitFor(); await req.getByRole("button", { name: "Yes" }).click(); await req.getByText("How many sides?").waitFor(); await page.screenshot({ path: here + "/p5.png" }); await req.getByRole("button", { name: "20" }).click(); await page.getByText("It rolled 4 of 20").last().waitFor(); ok("a tool that it made itself works at once");
  });

  await part("restart", async () => {
    await sleep(2500); kill(p); await sleep(1500); await start(); await sleep(7000); await page.goto(session); await page.reload(); await sleep(2000); await ask("What do you remember?"); await page.getByText(/I remember [2-9] questions/).waitFor(); ok("after a restart:", await page.locator(".assistant").last().innerText(), "| messages shown:", await page.locator(".message, .tool").count());
  });

  await part("trust", async () => {
    await page.locator(".side a.item").filter({ hasText: "Assistant" }).last().click(); await sleep(800); await page.getByLabel("Files and commands").selectOption("on"); await page.screenshot({ path: here + "/p6.png", fullPage: true }); await page.getByRole("button", { name: "Save" }).click(); await sleep(800); await page.goto(session); await sleep(800); const n = await page.getByText("The command said:").count(); await ask("Another note"); await page.getByText("The command said:").nth(n).waitFor(); ok("trusted, it does not ask:", await req.count());
    await page.locator(".side a.item").filter({ hasText: "Assistant" }).last().click(); await sleep(800); ok("the form remembers:", await page.getByLabel("Files and commands").inputValue()); await page.getByLabel("Things in MiXion").selectOption("ask"); await page.getByRole("button", { name: "Save" }).click(); await sleep(800); await page.goto(session); await sleep(800); await ask("light again"); await req.waitFor(); ok("asks before a lamp:", (await req.innerText()).replace(/\s+/g, " ")); await page.setViewportSize({ width: 390, height: 800 }); await page.emulateMedia({ colorScheme: "light" }); await sleep(400); await page.screenshot({ path: here + "/p7.png" }); await page.setViewportSize({ width: 1200, height: 1000 });
  });

  const key = existsSync(data + "/plugins") && JSON.stringify(asked).match(/MIXION_KEY|plugin-pi"/); ok("keys in what the model saw:", key); const folder = `${data}/plugins/pi/conversations`; ok("saved:", readdirSync(folder).join()); await page.getByRole("button", { name: "Remove" }).click(); await sleep(4000); ok("after removing it:", readdirSync(folder).join() || "nothing");
  ok("log:", out.split("\n").filter((l) => /\[pi\]|\[chat\]/.test(l)).join(" / ") || "nothing from Pi");
} catch (e) { process.exitCode = 1; console.log("FAILED", e.message, out.slice(-1800)); await page?.screenshot({ path: here + "/failed.png" }); }
finally { console.log("page errors:", errors); await browser?.close(); kill(p); if (lamp) kill(lamp); await sleep(1500); try { rmSync(data, { recursive: true, force: true }); } catch {} process.exit(); }
