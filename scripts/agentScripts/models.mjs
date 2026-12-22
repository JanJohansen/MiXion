import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readFileSync, readdirSync } from "node:fs";
import { here, root } from "./place.mjs";
const data = mkdtempSync(here + "/data-"), errors = []; let out = "", browser, page, p; const asked = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), ok = (...t) => console.log("ok  ", ...t);
const start = async () => { out = ""; p = spawn("bun", ["mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data], { cwd: root, env: { ...process.env, MIXION_KEYS: data + "/keys" } }); p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d)); while (!out.includes("Open http")) await sleep(100); };
const kill = () => { try { execSync(`taskkill /PID ${p.pid} /T /F`, { stdio: "ignore" }); } catch {} };
const KEY = "a-long-secret-key";
createServer(async (q, r) => {
  const json = (v, s = 200) => { r.writeHead(s, { "content-type": "application/json" }); r.end(JSON.stringify(v)); };
  if (q.headers.authorization !== `Bearer ${KEY}`) return json({}, 401);
  if (q.url === "/v1/models") return json({ data: [{ id: "lab/one", name: "Lab: One", context_length: 5000 }, { id: "lab/two", name: "Lab: Two" }] });
  if (q.url !== "/v1/chat/completions") return json({}, 404);
  let body = ""; for await (const c of q) body += c; const request = JSON.parse(body); asked.push(request);
  for (const w of ["Answer ", "to: ", String(request.messages.at(-1)?.content)]) { r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: w } }] })}\n\n`); await sleep(100); } r.end("data: [DONE]\n\n");
}).listen(7497, "127.0.0.1");
try {
  await start(); browser = await chromium.launch({ channel: "msedge" }); page = await (await browser.newContext({ viewport: { width: 1200, height: 1000 }, colorScheme: "dark" })).newPage(); page.setDefaultTimeout(15000); page.on("pageerror", (e) => errors.push(e.stack)); page.on("dialog", (d) => d.accept());
  await page.goto("http://localhost:7498"); await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(out)[1]); await page.getByRole("button", { name: "Continue" }).click(); await sleep(500);
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();
  const card = page.locator('[data-plugin="models"]'); await card.getByRole("button", { name: /Approve/ }).click(); await sleep(6000);
  const open = async () => { const row = card.getByRole("button", { name: /^Show or hide the details/ }); if ((await row.getAttribute("aria-expanded")) === "false") await row.click(); if (!(await card.locator("details").evaluate((e) => e.open))) await card.locator("summary").click(); await sleep(200); };
  await open(); await card.scrollIntoViewIfNeeded(); await page.screenshot({ path: here + "/s1.png" });
  const entries = () => card.locator("fieldset").evaluateAll((l) => l.map((e) => e.dataset.entry).join());
  ok("found:", await entries(), "| buttons:", (await card.getByRole("button").allInnerTexts()).join(" / "));
  await card.getByRole("button", { name: "Add another" }).click(); const box = card.locator('[data-entry="+1"]');
  await box.getByLabel("New, Name").fill("Big box"); await box.getByLabel("Big box, Address").fill("http://127.0.0.1:7497"); await box.getByLabel("Big box, Key", { exact: true }).fill("wrong"); await page.screenshot({ path: here + "/s2.png" });
  if (await card.getByRole("button", { name: "Remove LM Studio" }).count()) await card.getByRole("button", { name: "Remove LM Studio" }).click();
  await card.getByRole("button", { name: /^Save/ }).click(); await sleep(6000); await open(); ok("after saving:", await entries());
  const big = card.locator('[data-entry="bigBox"]'); ok("key:", JSON.stringify(await big.getByLabel("Big box, Key", { exact: true }).evaluate((e) => [e.value, e.placeholder])));
  await page.goto("http://localhost:7498/apps/explorer/#/object/plugin-models/bigBox"); await sleep(1500); ok("with a wrong key, the Explorer shows the problem:", (await page.locator("body").innerText()).includes("It does not accept the key")); await page.screenshot({ path: here + "/s3.png" });
  await page.goto("http://localhost:7498/"); await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click(); await card.waitFor(); await open(); await big.getByLabel("Big box, Key", { exact: true }).fill(KEY); await card.getByRole("button", { name: /^Save/ }).click(); await sleep(6000); await open(); await card.scrollIntoViewIfNeeded(); await page.screenshot({ path: here + "/s4.png" });
  await page.goto("http://localhost:7498/apps/chat/"); await page.getByRole("heading", { name: "Welcome" }).waitFor(); await sleep(1500); const sel = page.getByLabel("Model"); ok("models to choose:", (await sel.locator("option").allInnerTexts()).join(" | ")); const two = (await sel.locator("option").allInnerTexts()).find((t) => t.includes("Two")); await sel.selectOption({ label: two });
  await page.getByRole("button", { name: "Create" }).click(); await page.getByLabel("Message").fill("Good morning"); await page.keyboard.press("Enter"); await page.getByText("Answer to: Good morning").waitFor(); ok("asked", asked.at(-1).model); await page.screenshot({ path: here + "/s5.png" });
  // Where the key is.
  const log = out.includes(KEY); const files = readdirSync(data, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.parentPath + "/" + f.name).filter((f) => { try { return readFileSync(f).includes(KEY); } catch { return false; } }); ok("the key is in the log:", log, "| in files:", files.map((f) => f.slice(data.length)).join());
  await sleep(Number(process.env.WAIT ?? 3000)); kill(); await sleep(1500); await start(); await sleep(5000); await page.reload(); await sleep(1500); await page.locator(".list a.item").first().click(); await page.getByLabel("Message").fill("And again"); await page.keyboard.press("Enter"); await page.getByText("Answer to: And again").waitFor(); ok("after a restart the model got", asked.at(-1).messages.length, "messages");
  await page.goto("http://localhost:7498/"); await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click(); await card.waitFor(); await open(); await card.getByRole("button", { name: "Remove Big box, Key" }).click(); await card.getByRole("button", { name: /^Save/ }).click(); await sleep(3000); await open(); ok("key removed:", JSON.stringify(await big.getByLabel("Big box, Key", { exact: true }).getAttribute("placeholder")));
} catch (e) { process.exitCode = 1; console.log("FAILED", e.message, out.slice(-1200)); await page?.screenshot({ path: here + "/failed.png" }); }
finally { console.log("page errors:", errors); await browser?.close(); kill(); await sleep(1000); rmSync(data, { recursive: true, force: true }); process.exit(); }
