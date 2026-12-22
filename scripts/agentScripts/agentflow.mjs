import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { here, root } from "./place.mjs";
const data = mkdtempSync(here + "/data-"), errors = []; let out = "", browser, page, p, n = 1, last = null; const asked = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), ok = (...t) => console.log("ok  ", ...t);
const start = async () => { out = ""; p = spawn("bun", ["mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data], { cwd: root, env: { ...process.env, MIXION_KEYS: data + "/keys" } }); p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d)); while (!out.includes("Open http")) await sleep(100); };
const kill = () => { try { execSync(`taskkill /PID ${p.pid} /T /F`, { stdio: "ignore" }); } catch {} };
// A pretend Seppia.
createServer(async (q, r) => {
  const json = (v) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify(v)); };
  if (q.url === "/health") return json({ status: "ok", waiting: 0, running: false });
  if (q.url === "/v1/models") return json({ data: [{ id: "qwen", owned_by: "seppia", max_model_len: 256000, input_modalities: ["text"] }] });
  if (q.url === "/v1/stats") return json({ gpu: {}, last_request: last });
  let body = ""; for await (const c of q) body += c; const { messages = [] } = JSON.parse(body || "{}"); asked.push(messages);
  for (const w of ["Answer ", "to: ", String(messages.at(-1)?.content)]) r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: w } }] })}\n\n`); r.end("data: [DONE]\n\n"); last = { n: n++ };
}).listen(7497, "127.0.0.1");
try {
  await start(); browser = await chromium.launch({ channel: "msedge" }); page = await (await browser.newContext({ viewport: { width: 1400, height: 850 }, colorScheme: "dark" })).newPage(); page.setDefaultTimeout(15000); page.on("pageerror", (e) => errors.push(e.stack)); page.on("dialog", (d) => d.accept());
  await page.goto("http://localhost:7498"); await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(out)[1]); await page.getByRole("button", { name: "Continue" }).click(); await sleep(500);
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();
  const card = page.locator('[data-plugin="seppia"]'); await card.getByRole("button", { name: /Approve/ }).click(); await card.getByLabel("Model", { exact: true }).fill("x.gguf"); await card.getByLabel("Port").first().fill("7497"); await card.getByRole("button", { name: /^Save/ }).click(); await card.getByText("running", { exact: true }).waitFor(); ok("pretend Seppia is used");

  await page.goto("http://localhost:7498/apps/flow/"); await page.getByRole("button", { name: "New flow" }).click(); await page.getByPlaceholder("Name of the flow").fill("House"); await page.keyboard.press("Enter"); const pal = page.getByLabel("Palette"), find = page.getByLabel("Find a node"); await pal.waitFor(); await sleep(1000);
  const add = async (search, name) => { await find.fill(search); await sleep(200); const b = pal.locator(".item > button:first-child").filter({ hasText: name }).first(); await b.click(); await sleep(250); };
  await add("Agent", /^\s*Agent/); await add("Session", /Session with Basic/); await add("Text", /^\s*Text/); await add("Log", /^\s*Log/);
  const nodes = page.locator("section.node"); ok("nodes:", await nodes.evaluateAll((l) => l.map((e) => e.dataset.node).join()));
  const id = async (k) => (await nodes.evaluateAll((l) => l.map((e) => e.dataset.node))).find((x) => x.toLowerCase().includes(k)) ; const [A, C, T, L] = [await id("agent"), await id("sess") ?? await id("conv"), await id("text"), await id("log")];
  await page.getByRole("button", { name: "Show all" }).click(); await sleep(300);
  const link = async (from, to) => { await page.locator(`.dot[data-side="from"][data-end="${from}"]`).focus(); await page.keyboard.press("Enter"); await page.locator(`.dot[data-side="to"][data-end="${to}"]`).focus(); await page.keyboard.press("Enter"); await sleep(200); };
  await link(`${A}.agent`, `${C}.agent`); await link(`${T}.sent`, `${C}.send`); await link(`${C}.answer`, `${L}.input`);
  await page.screenshot({ path: here + "/f1.png" });
  const choose = async (k) => { await page.locator(`[data-node="${k}"] header`).click(); await sleep(200); }, side = page.getByLabel("Selected");
  await choose(A); await page.screenshot({ path: here + "/f2.png" }); ok("agent settings:", (await side.locator(".field > span:first-child").allInnerTexts()).map((t) => t.replace(/\s+/g, " ")).join(" | "));
  await side.getByLabel("instructions").fill("Be short"); await page.keyboard.press("Tab"); const prov = side.getByLabel(/languageModel, provider/); ok("provider control:", await prov.evaluate((e) => e.tagName + " " + [...(e.options ?? [])].map((o) => o.text).join(" / "))); await prov.selectOption({ index: 1 }); await sleep(200);
  await choose(T); await side.getByLabel("text").first().fill("Say good morning"); await page.keyboard.press("Tab"); await sleep(200);
  await page.getByRole("button", { name: "Deploy" }).click(); await sleep(2000); ok("problems:", (await page.locator(".problem").allInnerTexts()).join(" | ") || "none");
  await choose(T); await page.screenshot({ path: here + "/f3.png" }); await side.getByRole("button", { name: "Call" }).first().click(); await sleep(2000); ok("asked:", JSON.stringify(asked.at(-1)));
  await choose(L); await side.getByLabel("Log").waitFor(); ok("log:", (await side.getByLabel("Log").innerText()).replace(/\s+/g, " ")); await page.screenshot({ path: here + "/f4.png" });
  await choose(C); await sleep(300); await page.screenshot({ path: here + "/f5.png" });

  // The flow has the permissions of this browser, until an administrator ends that.
  const openFlow = async () => { await page.goto("http://localhost:7498/apps/flow/"); await page.getByRole("link", { name: /House/ }).first().click(); await nodes.first().waitFor(); }, status = (text) => page.locator(".bar .status").getByText(text, { exact: true }).waitFor();
  await page.goto("http://localhost:7498/#/home/acting"); const mandate = page.locator("[data-mandate]"); await mandate.getByText("this browser").waitFor(); ok("mandate:", (await mandate.innerText()).replace(/\s+/g, " ")); await page.screenshot({ path: here + "/f8.png" });
  await mandate.getByRole("button", { name: "End…" }).click(); await mandate.waitFor({ state: "detached" }); await openFlow(); await status("Runs with errors"); ok("without it:", (await page.locator(".problem").allInnerTexts()).slice(0, 2).join(" | ")); await page.screenshot({ path: here + "/f9.png" });
  await page.getByRole("button", { name: "Deploy" }).click(); await status("Running"); ok("it runs after another deploy");

  await page.goto("http://localhost:7498/apps/chat/"); await sleep(1200); await page.locator(".list a.item").first().click(); await page.locator(".message.assistant").first().waitFor(); ok("chat list:", (await page.locator(".list").innerText()).replace(/\s+/g, " "), "| agents:", (await page.locator("section").first().innerText()).replace(/\s+/g, " ")); await page.screenshot({ path: here + "/f6.png" });
  await page.getByLabel("Message").fill("And again"); await page.keyboard.press("Enter"); await sleep(1500); ok("messages sent the second time:", asked.at(-1).length);
  kill(); await sleep(1500); await start(); await sleep(5000); await page.goto("http://localhost:7498/apps/flow/"); await sleep(500); const fl = page.getByRole("link", { name: /House/ }); if (await fl.count()) await fl.first().click(); await nodes.first().waitFor(); await sleep(1500); ok("after a restart, problems:", (await page.locator(".problem").allInnerTexts()).join(" | ") || "none");
  await choose(T); await side.getByRole("button", { name: "Call" }).first().click(); await sleep(2000); ok("after a restart the model got", asked.at(-1).length, "messages"); await page.screenshot({ path: here + "/f7.png" });
} catch (e) { process.exitCode = 1; console.log("FAILED", e.message, out.slice(-1200)); await page?.screenshot({ path: here + "/failed.png" }); }
finally { console.log("page errors:", errors); await browser?.close(); kill(); await sleep(1000); rmSync(data, { recursive: true, force: true }); process.exit(); }
