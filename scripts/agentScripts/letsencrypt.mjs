// A certificate from a pretended Let's Encrypt: what MiXion does when it cannot be renewed, what
// Administration says then, the renewal, and a browser that uses the name. The real one needs a domain.
import { execSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { chromium } from "playwright-core";
import { here, root } from "./place.mjs";

const data = mkdtempSync(`${here}/data-`);
const env = { ...process.env, MIXION_KEYS: `${data}/keys` };
const ports = ["--port", "7498", "--hub-port", "7499", "--https-port", "7496", "--hub-network-port", "7497", "--data", data];
const NAME = "mixion.example.com";
const errors = [];
const running = new Set();
let browser, page, mixion;

function run(...args) {
  const program = spawn("bun", args, { cwd: root, env });
  program.out = "";
  for (const stream of [program.stdout, program.stderr]) stream.on("data", (piece) => (program.out += piece));
  running.add(program);
  return program;
}
async function stop(program) {
  running.delete(program);
  if (program.exitCode !== null) return;
  const ended = new Promise((done) => program.once("exit", done));
  if (process.platform === "win32") execSync(`taskkill /pid ${program.pid} /T /F`, { stdio: "ignore" });
  else program.kill();
  await ended;
}
async function check(what, isTrue, ms = 15_000) {
  const end = Date.now() + ms;
  while (!(await isTrue())) {
    if (Date.now() > end) throw new Error(`Not true: ${what}`);
    await new Promise((done) => setTimeout(done, 50));
  }
  console.log("ok  ", what);
}
const command = (...args) => {
  const { stdout, stderr, status } = spawnSync("bun", ["mixion", "certificate", ...args, "--data", data], { cwd: root, env, encoding: "utf8", input: "" });
  return { text: stdout + stderr, status };
};
const certificate = () => readFileSync(`${data}/letsencrypt/server.crt`, "utf8");

try {
  const refused = command("--letsencrypt", "hub.lan");
  await check("a name at home is refused", () => refused.status === 1 && refused.text.includes("mixion.example.com"));

  // One that was made 80 days ago, so only 10 of its 90 days are left.
  const program = `
    import { getCertificate } from "./packages/host/src";
    import { pretend } from "./packages/host/test/authority";
    const authority = pretend(7494, 7495);
    authority.age = 80;
    await getCertificate({ folder: ${JSON.stringify(`${data}/letsencrypt`)}, names: ["${NAME}"], port: 7494, agree: () => true, server: authority.url });
    process.exit(0);`;
  const made = run("-e", program);
  await check("there is a certificate", () => made.exitCode !== null);
  if (made.exitCode !== 0) throw new Error(made.out);
  const old = certificate();

  // Nobody answers now.
  mixion = run("mixion", "start", ...ports);
  await check("MiXion starts with the old certificate", () => mixion.out.includes(`From other machines: https://${NAME}:7496`), 90_000); // It may build all apps first.
  await check("it tells why there is no new one", () => /could not be renewed[^]*127\.0\.0\.1:7495 did not answer/.test(mixion.out));
  await check("the old one stays", () => certificate() === old);
  browser = await chromium.launch({ channel: "msedge", args: [`--host-resolver-rules=MAP ${NAME} 127.0.0.1`] });
  page = await (await browser.newContext({ viewport: { width: 1300, height: 820 }, colorScheme: "light" })).newPage();
  page.on("pageerror", (error) => errors.push(error.stack));
  await page.goto("http://localhost:7498");
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(mixion.out)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await check("the administrator is in", () => page.getByRole("navigation", { name: "Apps" }).isVisible());
  const others = page.getByRole("region", { name: "Tablets and phones" });
  const system = async () => {
    await page.goto("http://localhost:7498/apps/home/#/home/system");
    await page.reload();
  };
  await system();
  await check("System warns", () => others.getByText("should have been renewed by now").isVisible());
  await check("and tells the address", () => others.getByText(`https://${NAME}:7496`, { exact: true }).isVisible());
  await page.screenshot({ path: `${here}/letsencrypt-late.png` });
  await stop(mixion);

  const authority = run("packages/host/test/authority.ts", "7495", "7494");
  await check("the authority answers again", () => authority.out.includes("/directory"));
  mixion = run("mixion", "start", ...ports);
  await check("MiXion gets a new certificate by itself", () => mixion.out.includes("There is a new certificate"));
  await check("which is another one", () => certificate() !== old);
  await check("MiXion has started", () => mixion.out.includes("Open http"));
  await system();
  await check("System is content", () => others.getByText("They need no file").isVisible());
  await page.screenshot({ path: `${here}/letsencrypt-system.png` });

  const tablet = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
  tablet.on("pageerror", (error) => errors.push(error.stack));
  await tablet.goto(`https://${NAME}:7496`);
  await check("a browser with the name waits for an administrator", () => tablet.getByText(/approve/i).first().isVisible());
  await stop(mixion);

  const back = command("127.0.0.1");
  await check("the command goes back to MiXion's own", () => back.text.includes("instead of the one from Let's Encrypt"));
  mixion = run("mixion", "start", ...ports);
  await check("which is used", () => mixion.out.includes("begins at https://127.0.0.1:7496/certificate"));
  if (errors.length > 0) throw new Error(errors.join("\n"));
  console.log("Everything works");
} catch (error) {
  console.error(error);
  console.error(errors.join("\n"), mixion?.out.slice(-2000));
  await page?.screenshot({ path: `${here}/letsencrypt-problem.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close();
  for (const program of [...running]) await stop(program);
  rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
