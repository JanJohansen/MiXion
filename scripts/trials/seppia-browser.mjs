// The plugin for Seppia in a real MiXion, with a browser and a real model. Windows only.
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
const root = new URL("../..", import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/i, ""), shots = `${root}scripts/trials/work`;
const MODEL = process.env.MODEL_FILE;
if (!MODEL) throw new Error("Set MODEL_FILE to the whole path of a .gguf file");
mkdirSync(shots, { recursive: true });
const data = mkdtempSync(shots + "/data-"), errors = []; let out = "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (f, what, tries = 300) => { for (let i = 0; i < tries; i++) { if (await f()) return; await sleep(50); } throw new Error("timeout: " + what); };
const ok = (t) => console.log("ok  ", t);
const vram = () => Number(execSync("nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits").toString());
const alive = () => fetch("http://127.0.0.1:7497/health").then(() => true, () => false);
const p = spawn("bun", ["mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data], { cwd: root, env: { ...process.env, MIXION_KEYS: data + "/keys" } });
p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
let browser, page;
try {
  await wait(() => out.includes("Open http"), "start", 1200);
  browser = await chromium.launch({ channel: "msedge" });
  page = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
  page.on("pageerror", (e) => errors.push(e.stack)); page.on("dialog", (d) => d.accept());
  await page.goto("http://localhost:7498");
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(out)[1]); await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();
  const card = page.locator('[data-plugin="seppia"]'); await card.waitFor();
  await card.screenshot({ path: shots + "/s0-card.png" });
  await card.getByRole("button", { name: /Approve/ }).click(); await sleep(500);
  await card.screenshot({ path: shots + "/s1-settings.png" });
  await card.getByLabel("Model", { exact: true }).fill(MODEL);
  await card.getByLabel("Context").fill("256000"); await card.getByLabel("Port").fill("7497");
  await card.getByLabel("Other options").fill("--drafter mtp --quant kv=seal2 --embed-host");
  await card.getByRole("button", { name: /Save/ }).click();
  await card.getByText("running", { exact: true }).waitFor(); ok("approved, and the settings saved");
  const before = vram();
  await card.getByRole("link", { name: "Seppia" }).last().click();
  const explorer = page.frameLocator('iframe[title="Explorer"]');
  await explorer.getByRole("heading", { name: "Seppia", exact: true }).waitFor(); await sleep(500);
  await page.screenshot({ path: shots + "/s2-off.png" });
  if (await alive()) throw new Error("it started by itself");
  const mode = explorer.locator('[data-port="ins.mode"] select');
  const t = Date.now(); await mode.selectOption("on");
  await wait(alive, "Seppia", 2400); await explorer.getByText("running").first().waitFor(); await sleep(800);
  await page.screenshot({ path: shots + "/s3-on.png" }); ok(`switched on in ${((Date.now() - t) / 1000).toFixed(1)} s, memory ${before} -> ${vram()} MiB`);
  const answer = await (await fetch("http://127.0.0.1:7497/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "qwen4-35b-a3b", max_tokens: 400, messages: [{ role: "user", content: "What is the capital of Denmark? One word." }] }) })).json();
  ok("answer: " + JSON.stringify(answer.choices?.[0]?.message?.content));
  await mode.selectOption("off");
  await wait(async () => !(await alive()), "off"); await sleep(1500); ok(`switched off, memory ${vram()} MiB`);
  await mode.selectOption("on"); await wait(alive, "on again", 2400); await sleep(1500);
  // The worst case: the connector is killed.
  const pid = execSync(`powershell -NoProfile -Command "(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*run-plugin.ts*seppia*' -and $_.CommandLine -notlike '*powershell*' }).ProcessId"`).toString().trim().split(/\s+/);
  console.log("     connector", pid.join(","));
  execSync(`taskkill /PID ${pid[0]} /F`); await wait(async () => !(await alive()), "Seppia ended with the connector", 200); ok("Seppia ended when the connector was killed");
  await wait(alive, "it came back, since it should be on", 2400); ok("the Host started the connector again, and Seppia came back on");
  const host = execSync(`powershell -NoProfile -Command "(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*cli.ts*--port*7498*' -and $_.CommandLine -notlike '*powershell*' }).ProcessId"`).toString().trim().split(/\s+/);
  console.log("     MiXion", host.join(","));
  // Without /T: only MiXion itself, as when it crashes.
  for (const id of host) try { execSync(`taskkill /PID ${id} /F`, { stdio: "ignore" }); } catch {}
  await wait(async () => !(await alive()), "ended with MiXion", 400); await sleep(1500); ok(`ended with MiXion, memory ${vram()} MiB`);
} catch (e) { console.log("FAILED", e.message); await page?.screenshot({ path: shots + "/s-failed.png" }); console.log(out.slice(-1500)); }
finally { console.log("page errors:", errors); await browser?.close(); try { execSync(`taskkill /PID ${p.pid} /T /F`, { stdio: "ignore" }); } catch {} await sleep(1500); rmSync(data, { recursive: true, force: true }); process.exit(); }
