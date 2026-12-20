// The page around the apps: its icons, the side bars, Settings, and a page as narrow as a phone.
import { execSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { chromium } from "playwright-core";
import { here, root } from "./place.mjs";

const data = mkdtempSync(`${here}/data-`);
const errors = [];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
let out = "";
let browser, page;
const mixion = spawn("bun", ["mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data], {
  cwd: root,
  env: { ...process.env, MIXION_KEYS: `${data}/keys` },
});
for (const stream of [mixion.stdout, mixion.stderr]) stream.on("data", (piece) => (out += piece));

/** Waits until it is true. */
async function check(what, isTrue) {
  const end = Date.now() + 8000;
  while (!(await isTrue())) {
    if (Date.now() > end) throw new Error(`Not true: ${what}`);
    await sleep(50);
  }
  console.log("ok  ", what);
}
const picture = (name) => page.screenshot({ path: `${here}/look-${name}.png` });

try {
  while (!out.includes("Open http")) await sleep(100);
  browser = await chromium.launch({ channel: "msedge" });
  page = await (await browser.newContext({ viewport: { width: 1300, height: 820 }, colorScheme: "light" })).newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => errors.push(error.stack));
  page.on("response", (answer) => answer.url().includes("/icons/") && !answer.ok() && errors.push(`${answer.status()} ${answer.url()}`));
  await page.goto("http://localhost:7498");
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(out)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  // --- As an app ---
  const browserItself = await page.context().newCDPSession(page);
  const manifest = await browserItself.send("Page.getAppManifest");
  await check("the manifest has no mistakes", () => manifest.url.endsWith("/apps/home/manifest.webmanifest") && manifest.errors.length === 0);
  const { installabilityErrors } = await browserItself.send("Page.getInstallabilityErrors");
  // The browser of a test is always private.
  const missing = installabilityErrors.map(({ errorId }) => errorId).filter((id) => id !== "in-incognito");
  if (missing.length > 0) throw new Error(`MiXion cannot be installed: ${missing.join(", ")}`);
  console.log("ok  ", "MiXion can be installed");
  const { start_url, icons } = JSON.parse(manifest.data);
  const sizes = await page.evaluate(
    ([icons, base]) =>
      Promise.all(
        icons.map(async ({ src }) => {
          const image = new Image();
          image.src = new URL(src, base).href;
          await image.decode();
          return `${image.naturalWidth}x${image.naturalHeight}`;
        }),
      ),
    [icons, manifest.url],
  );
  await check("its icons have the sizes that it tells", () => sizes.join() === icons.map(({ sizes }) => sizes).join());
  await check("it begins with this page", () => new URL(start_url, manifest.url).href === page.url().split("#")[0]);

  const apps = page.getByRole("navigation", { name: "Apps" });
  /** The bars of Android around the app must have the colour of those in the page. */
  const fits = async (file) => {
    const { url, data } = await browserItself.send("Page.getAppManifest");
    const { theme_color, background_color, ...rest } = JSON.parse(data);
    const isFitting = await page.evaluate(
      ([bar, back]) => {
        const probe = document.body.appendChild(document.createElement("i"));
        const rgb = (colour) => ((probe.style.color = colour), getComputedStyle(probe).color);
        const colours = [bar, document.querySelector("meta[name=theme-color]").content, back].map(rgb);
        probe.remove();
        const [inPage, behind] = [document.querySelector("nav[aria-label=Apps]"), document.documentElement].map((part) => getComputedStyle(part).backgroundColor);
        return colours.join() === [inPage, inPage, behind].join();
      },
      [theme_color, background_color],
    );
    return isFitting && url.endsWith(`/${file}`) && JSON.stringify(rest) === same;
  };
  await apps.waitFor();
  const { theme_color: _, background_color: __, ...others } = JSON.parse(manifest.data);
  const same = JSON.stringify(others);
  await check("the app has the light colours of the page", () => fits("manifest.webmanifest"));
  await page.emulateMedia({ colorScheme: "dark" });
  await check("and the dark ones when the machine is dark", () => fits("manifest-dark.webmanifest"));
  await page.emulateMedia({ colorScheme: "light" });
  await check("and light again", () => fits("manifest.webmanifest"));
  const app = (name) => apps.getByRole("link", { name, exact: true });
  await app("Flows").click();
  const flows = page.frameLocator('iframe[title="Flows"]');
  const side = flows.getByRole("navigation", { name: "Flows and nodes" });
  await flows.getByRole("button", { name: "New flow" }).click();
  await flows.getByPlaceholder("Name of the flow").fill("Light in the hall");
  await flows.getByPlaceholder("Name of the flow").press("Enter");
  await check("the nodes are in the side bar", () => side.getByLabel("Find a node").isVisible());
  await picture("flows");

  // --- The side bar ---
  const width = async () => (await side.boundingBox())?.width ?? 0;
  const before = await width();
  const grip = await flows.getByRole("separator", { name: "Width of the side bar" }).boundingBox();
  await page.mouse.move(grip.x + 2, 300);
  await page.mouse.down();
  await page.mouse.move(grip.x + 82, 300, { steps: 4 });
  await page.mouse.up();
  await check("the side bar can be made wider", async () => (await width()) === before + 80);
  await app("Flows").click();
  await check("the icon of the app hides it", () => side.isHidden());
  await page.keyboard.press("Control+b");
  await check("Ctrl+B shows it", () => side.isVisible());
  await flows.getByLabel("Find a node").press("Control+b");
  await check("also when the keyboard is in the app", () => side.isHidden());
  await page.keyboard.press("Control+b");
  await side.waitFor();
  await app("Explorer").click();
  const explorer = page.frameLocator('iframe[title="Explorer"]').getByRole("navigation", { name: "Contents" });
  await check("other apps have the same width", async () => Math.round((await explorer.boundingBox())?.width ?? 0) === before + 80);
  await picture("explorer");
  for (const name of ["Chat", "Recorder", "Audio"]) {
    await app(name).click();
    await page.frameLocator(`iframe[title="${name}"]`).locator(".side").waitFor();
    await picture(name.toLowerCase());
  }
  await app("Administration").click();
  await page.getByRole("heading", { name: "Plugins" }).waitFor();
  await picture("admin");
  const details = page.getByRole("button", { name: "Show or hide the details of Recorder", exact: true });
  const isOpen = async () => (await details.getAttribute("aria-expanded")) === "true";
  await check("a plugin shows one line", async () => !(await isOpen()));
  await details.press("Enter");
  await check("the keyboard opens it", async () => (await isOpen()) && (await page.locator('[data-plugin="recorder"] dl').isVisible()));

  // --- Ctrl+K ---
  await app("Flows").click();
  await flows.getByLabel("Find a node").press("Control+k");
  const palette = page.getByRole("dialog", { name: "Quick open" });
  await check("Ctrl+K in an app opens the palette, which has the keyboard", () => palette.getByRole("textbox").evaluate((field) => field === document.activeElement && document.hasFocus()));
  const rows = await palette.locator(".row").count();
  for (let i = 1; i < rows; i++) await page.keyboard.press("ArrowDown");
  await check("the keys never choose something that cannot be seen", () =>
    palette.locator(".results").evaluate((list) => {
      const [chosen, around] = [list.querySelector(".active"), list].map((part) => part.getBoundingClientRect());
      return list.scrollHeight > list.clientHeight && chosen.top >= around.top && chosen.bottom <= around.bottom + 1;
    }));
  await page.keyboard.type("hub/devices");
  await check("another search begins at the top", () => palette.locator(".row").first().evaluate((row) => row.classList.contains("active")));
  await picture("palette");
  await page.keyboard.press("Enter");
  await check("what was chosen is shown in the Explorer", () => page.frameLocator('iframe[title="Explorer"]').locator('[data-port="outs.devices"]').isVisible());
  await check("and the palette is gone", () => palette.isHidden());
  await picture("object");

  // --- Settings ---
  await app("Settings").click();
  await page.getByLabel("Dark", { exact: true }).check();
  await app("Flows").click();
  /** The colour behind everything, as it is drawn. */
  const isDark = (place) => place.locator("html").evaluate((html) => /^rgb\((\d+)/.exec(getComputedStyle(html).backgroundColor)?.[1] < 60);
  await check("dark is for all apps, also those that are open", async () => (await isDark(flows)) && (await isDark(page)));
  await check("also around the app, when dark was chosen in Settings", () => fits("manifest-dark.webmanifest"));
  await picture("dark");
  await app("Settings").click();
  await page.getByLabel("Begin with").selectOption({ label: "Recorder" });
  await picture("settings");
  await page.goto("http://localhost:7498/apps/home/");
  await check("it begins with the chosen app", async () => (await app("Recorder").getAttribute("aria-current")) === "page");

  // --- As on a phone that lies down, where there is no room for all icons ---
  await page.setViewportSize({ width: 844, height: 300 });
  await app("Settings").click();
  await check("Settings can be reached on a low page", () => page.getByLabel("Begin with").isVisible());

  // --- As on a phone ---
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("http://localhost:7498/#/flow");
  await page.reload();
  const bar = await apps.boundingBox();
  await check("the icons are at the bottom", () => bar.y > 700 && bar.width === 390);
  await check("the side bar is closed", () => side.isHidden());
  await picture("phone");
  await flows.getByRole("button", { name: "Flows", exact: true }).click();
  await check("a button opens it", () => side.isVisible());
  await picture("phone-side");
  await side.getByRole("link", { name: "Light in the hall" }).click();
  await check("it closes when something is chosen", () => side.isHidden());
  await page.goto("http://localhost:7498/apps/chat/");
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await picture("phone-chat");
} catch (error) {
  console.log("FAILED", error.message, out.slice(-800));
  await page?.screenshot({ path: `${here}/failed.png` });
  process.exitCode = 1;
} finally {
  console.log("page errors:", errors);
  await browser?.close();
  execSync(process.platform === "win32" ? `taskkill /PID ${mixion.pid} /T /F` : `kill ${mixion.pid}`, { stdio: "ignore" });
  await sleep(1000);
  rmSync(data, { recursive: true, force: true, maxRetries: 5 });
}
