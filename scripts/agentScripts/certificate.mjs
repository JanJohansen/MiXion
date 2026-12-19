// MiXion's own certificate: what Administration shows, the page for tablets, and a tablet that uses it.
// The file is not installed, since that would change this computer. The tests of the Host check that
// clients with the file trust it. Here, the "tablet" continues in spite of the warning.
import { execFileSync, execSync, spawn } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { connect } from "node:tls";
import { chromium } from "playwright-core";
import { here, root } from "./place.mjs";

const data = mkdtempSync(`${here}/data-`);
const errors = [];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const env = { ...process.env, MIXION_KEYS: `${data}/keys` };
const ports = ["--port", "7498", "--hub-port", "7499", "--https-port", "7496", "--hub-network-port", "7497", "--data", data];
const OUTSIDE = "https://127.0.0.1:7496";
let out = "";
let browser, trusting, page, mixion;

function start() {
  out = "";
  mixion = spawn("bun", ["mixion", "start", ...ports], { cwd: root, env });
  for (const stream of [mixion.stdout, mixion.stderr]) stream.on("data", (piece) => (out += piece));
}
async function stop() {
  if (!mixion || mixion.exitCode !== null) return;
  const ended = new Promise((done) => mixion.once("exit", done));
  if (process.platform === "win32") execSync(`taskkill /pid ${mixion.pid} /T /F`, { stdio: "ignore" });
  else mixion.kill();
  await ended;
}
/** Waits until it is true. */
async function check(what, isTrue, ms = 15_000) {
  const end = Date.now() + ms;
  while (!(await isTrue())) {
    if (Date.now() > end) throw new Error(`Not true: ${what}`);
    await sleep(50);
  }
  console.log("ok  ", what);
}
const isReady = () => check("MiXion has started", () => out.includes("Open http"), 90_000); // It may build all apps first.

try {
  start();
  await isReady();
  browser = await chromium.launch({ channel: "msedge" });
  const admin = await browser.newContext({ viewport: { width: 1300, height: 820 }, colorScheme: "light" });
  page = await admin.newPage();
  page.on("pageerror", (error) => errors.push(error.stack));
  await page.goto("http://localhost:7498");
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(out)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await check("the administrator is in", () => page.getByRole("navigation", { name: "Apps" }).isVisible());
  const system = async () => {
    await page.goto("http://localhost:7498/apps/home/#/home/system");
    await page.reload();
  };
  await system();
  const others = page.getByRole("region", { name: "Tablets and phones" });
  await check("System says that only this computer can use it", () => others.getByText("Only this computer").isVisible());
  const field = others.getByLabel("Addresses and names of this computer");
  await check("it knows the address of this computer", async () => /\d+\.\d+\.\d+\.\d+/.test(await field.inputValue()));
  await page.screenshot({ path: `${here}/certificate-closed.png` });
  const letIn = others.getByRole("button", { name: "Let other devices in, and restart" });
  await field.fill("https://localhost");
  await letIn.click();
  await check("a wrong name is refused", () => others.getByRole("alert").getByText("Leave out https://").isVisible());
  await field.fill("127.0.0.1, localhost");
  await letIn.click();
  await check("MiXion has restarted, and tells where tablets begin", () => out.includes(`${OUTSIDE}/certificate`));
  await check("System has the fingerprint", () => others.locator("pre").isVisible());
  const told = execFileSync("bun", ["mixion", "certificate", "127.0.0.1", "localhost", "--data", data], { cwd: root, env, encoding: "utf8" });
  const lines = told.match(/^([0-9A-F]{2} ){7}[0-9A-F]{2}$/gm);
  await check("the command tells the fingerprint", () => lines.length === 4);
  const shown = async () => (await others.locator("pre").textContent()).trim().split(/\s*\n\s*/).join("|");
  await check("System shows the same fingerprint", async () => (await shown()) === lines.join("|"));
  await check("and the addresses", () => others.getByText(OUTSIDE, { exact: true }).isVisible());
  await page.screenshot({ path: `${here}/certificate-system.png` });

  const stranger = await (await browser.newContext()).newPage();
  const refusal = await stranger.goto(OUTSIDE).then(() => "", (error) => error.message);
  await check("a browser without the file warns", () => refusal.includes("ERR_CERT_AUTHORITY_INVALID"));

  const tablet = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 800, height: 1200 }, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 14; SM-X200) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36" })).newPage();
  tablet.on("pageerror", (error) => errors.push(error.stack));
  await tablet.goto(`${OUTSIDE}/certificate`);
  await check("the page opens what to do on Android", () => tablet.getByText("Install anyway").isVisible());
  await check("and not on an iPad", () => tablet.getByText("Certificate Trust Settings").isHidden());
  await check("it has the fingerprint", async () => (await tablet.locator("pre").textContent()).split("\n").join("|") === lines.join("|"));
  await tablet.screenshot({ path: `${here}/certificate-tablet.png`, fullPage: true });
  const [download] = await Promise.all([tablet.waitForEvent("download"), tablet.getByRole("link", { name: "Download MiXion.crt" }).click()]);
  await check("the file has its name", () => download.suggestedFilename() === "MiXion.crt");
  const file = readFileSync(await download.path(), "utf8");
  await check("it is the root, without its key", () => file === readFileSync(`${data}/certificate/root.crt`, "utf8") && !file.includes("KEY"));

  for (const address of [OUTSIDE, "https://localhost:7496"]) {
    await tablet.goto(address);
    await check(`${address} waits for an administrator`, () => tablet.getByText(/approve/i).first().isVisible());
  }
  const notice = (page) => page.getByRole("link", { name: "Install the certificate" });
  await check("somebody who continued is told, before the approval", () => notice(tablet).isVisible());
  await tablet.screenshot({ path: `${here}/certificate-notice.png` });
  await tablet.getByRole("button", { name: "Close" }).click();
  await check("which can be closed", () => notice(tablet).isHidden());
  await tablet.reload();
  await notice(tablet).click();
  await check("and leads to the page with the file", () => tablet.getByRole("link", { name: "Download MiXion.crt" }).isVisible());
  await tablet.goto(OUTSIDE);

  // As if the file were installed: this browser accepts the key that MiXion uses now. The command above
  // has made another one, which is in the folder and used later.
  const socket = connect({ host: "127.0.0.1", port: 7496, rejectUnauthorized: false });
  await once(socket, "secureConnect");
  const key = new X509Certificate(socket.getPeerCertificate().raw).publicKey.export({ type: "spki", format: "der" });
  socket.destroy();
  trusting = await chromium.launch({ channel: "msedge", args: [`--ignore-certificate-errors-spki-list=${createHash("sha256").update(key).digest("base64")}`] });
  const context = await trusting.newContext();
  const trusted = await context.newPage();
  const [worker] = await Promise.all([context.waitForEvent("serviceworker"), trusted.goto(OUTSIDE)]);
  await check("a browser with the file has tried", () => worker.url().endsWith("/trusted.js"));
  await check("nothing of that is left", () => trusted.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length === 0));
  await trusted.getByText(/approve/i).first().waitFor();
  await check("and it is told nothing", async () => (await notice(trusted).count()) === 0);
  await check("nor is the computer itself", async () => (await notice(page).count()) === 0);

  const can = await tablet.evaluate(() => [isSecureContext, Boolean(navigator.mediaDevices?.getUserMedia), "VideoDecoder" in window]);
  await check("it has the microphone and H.264", () => can.every(Boolean));
  await page.goto("http://localhost:7498/apps/home/#/home/devices");
  await check("Administration shows the tablet", () => page.getByText("Browser on Android").first().isVisible());

  page.on("dialog", (dialog) => dialog.accept());
  await system();
  await others.getByRole("button", { name: "Change the addresses" }).click();
  await field.fill("127.0.0.1");
  await others.getByRole("button", { name: "Use these, and restart" }).click();
  await check("another list of names is used after a restart", async () => (await others.locator("ul li").count()) === 1);
  await check("with the same file", async () => (await shown()) === lines.join("|"));
  await others.getByRole("button", { name: "Close to other devices" }).click();
  await check("it can be closed again", () => others.getByText("Only this computer").isVisible());
  await check("and then nobody answers", () => fetch(OUTSIDE).then(() => false, (error) => error.cause?.code === "ECONNREFUSED"));
  await check("the names are still there", async () => (await field.inputValue()) === "127.0.0.1");
  if (errors.length > 0) throw new Error(errors.join("\n"));
  console.log("Everything works");
} catch (error) {
  console.error(error);
  console.error(errors.join("\n"), out.slice(-2000));
  await page?.screenshot({ path: `${here}/certificate-problem.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close();
  await trusting?.close();
  await stop();
  rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
