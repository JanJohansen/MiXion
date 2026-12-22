// A dashboard and a group with scenes: made in the browser, moved by pointer and keys, and used, also as on a phone.
import { execSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { chromium } from "playwright-core";
import { here, root } from "./place.mjs";

const data = mkdtempSync(`${here}/data-`);
const errors = [];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const env = { ...process.env, MIXION_KEYS: `${data}/keys`, MIXION_URL: "ws://127.0.0.1:7499" };
const programs = [];
let browser, page;
function start(...args) {
  const program = spawn("bun", args, { cwd: root, env });
  const run = { program, out: "" };
  for (const stream of [program.stdout, program.stderr]) stream.on("data", (chunk) => (run.out += chunk));
  programs.push(run);
  return run;
}

/** Waits until it is what it should be. */
async function expect(what, read, wanted) {
  const end = Date.now() + 8000;
  for (;;) {
    const found = await read();
    if (JSON.stringify(found) === JSON.stringify(wanted)) return console.log("ok  ", what);
    if (Date.now() > end) throw new Error(`${what}: ${JSON.stringify(found)}, not ${JSON.stringify(wanted)}`);
    await sleep(50);
  }
}

const mixion = start("mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data);
try {
  while (!mixion.out.includes("Open http")) await sleep(100);
  browser = await chromium.launch({ channel: "msedge" });
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: "light" });
  page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => errors.push(error.stack));
  page.on("response", (answer) => answer.url().includes("/icons/") && !answer.ok() && errors.push(`${answer.status()} ${answer.url()}`));
  await page.goto("http://localhost:7498");
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(mixion.out)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("navigation", { name: "Apps" }).waitFor();
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();
  await page.getByRole("link", { name: /Clients/ }).click();
  for (const name of ["Kitchen", "Hall"]) {
    start("examples/lamp.ts", name);
    const row = page.getByText(`${name} (example)`).first();
    await row.waitFor();
    await page.getByRole("button", { name: "Approve", exact: true }).first().click();
    await page.getByRole("button", { name: "Approve", exact: true }).first().waitFor({ state: "detached" });
  }
  console.log("ok   two lamps are there");
  await page.goto("http://localhost:7498/apps/dashboard/");

  // --- A group with scenes ---

  const side = page.getByLabel("Dashboards and scenes");
  const dialog = page.getByRole("dialog");
  await side.getByRole("button", { name: "New group" }).click();
  await dialog.getByLabel("Name", { exact: true }).fill("Downstairs");
  for (const name of ["Kitchen lamp", "Hall lamp"]) await dialog.getByRole("checkbox", { name }).check();
  await expect("a thermometer cannot be in a scene", () => dialog.getByRole("checkbox", { name: /temperature/ }).count(), 0);
  await page.screenshot({ path: `${here}/dashboards-group.png` });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await side.getByRole("button", { name: "Downstairs" }).waitFor();

  // --- A dashboard ---

  await side.getByRole("button", { name: "New dashboard" }).click();
  await page.getByPlaceholder("Name of the dashboard").fill("Kitchen");
  await page.keyboard.press("Enter");
  await page.getByText("Add the first tile.").waitFor();
  const tile = (name) => page.getByRole("group", { name, exact: true });
  async function add(object, { name, show } = {}) {
    await page.getByRole("button", { name: "Add a tile" }).click();
    await dialog.getByLabel("Search for objects").fill(object);
    await dialog.getByRole("radio", { name: object }).check();
    if (show) await dialog.getByRole("combobox", { name: "Show" }).selectOption({ label: show });
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await tile(name).waitFor();
  }
  await add("Downstairs", { name: "Light" });
  await add("Kitchen lamp", { name: "Over the table" });
  await add("Hall lamp", { name: "Hall" });
  await add("Kitchen temperature", { name: "Warm" });

  const boxOf = async (name) => {
    const { x, y, width, height } = await tile(name).boundingBox();
    return [x, y, width, height].map(Math.round);
  };
  const places = async () => Object.fromEntries(await Promise.all(["Light", "Over the table", "Hall", "Warm"].map(async (name) => [name, await boxOf(name)])));
  await page.screenshot({ path: `${here}/dashboards-edit.png` });

  // --- Moving ---

  const before = await places();
  const [x, y] = before.Warm;
  const [toX, toY] = before.Light;
  await page.mouse.move(x + 60, y + 30);
  await page.mouse.down();
  await page.mouse.move(toX + 62, toY + 32, { steps: 8 });
  await expect("the tile shows where it will land", async () => (await boxOf("Warm")).slice(0, 2), [toX, toY]);
  await expect("the others make room at once", async () => (await boxOf("Light"))[1] > toY, true);
  await page.screenshot({ path: `${here}/dashboards-drag.png` });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect("Escape puts everything back", places, before);

  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByRole("group", { name: "Warm", exact: true }).waitFor();
  await page.mouse.move(x + 60, y + 30);
  await page.mouse.down();
  await page.mouse.move(toX + 62, toY + 32, { steps: 8 });
  await page.mouse.up();
  await expect("it stays where it was put", async () => (await boxOf("Warm")).slice(0, 2), [toX, toY]);
  await expect("another page sees it at once", async () => {
    // It has no side bar there, since that page only shows the dashboard.
    const { x } = await other.getByRole("group", { name: "Warm", exact: true }).boundingBox();
    return Math.abs(x - (await other.locator(".board").boundingBox()).x) < 3;
  }, true);
  await other.close();

  const [, , width, height] = await boxOf("Hall");
  await tile("Hall").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect("a key makes it wider", async () => (await boxOf("Hall"))[2] > width, true);
  await page.keyboard.press("Shift+ArrowDown");
  await expect("and higher, since it keeps the focus", async () => (await boxOf("Hall"))[3] > height, true);
  const inGrid = await places();

  // --- Placed freely ---

  const layout = page.getByRole("combobox", { name: "Layout" });
  await layout.selectOption("free");
  await page.locator('[data-look="free"]').waitFor();
  await expect("it begins as the grid looks", async () => {
    const found = await places();
    return Object.keys(found).every((name) => found[name].every((value, i) => Math.abs(value - inGrid[name][i]) <= 3));
  }, true);
  const free = await boxOf("Hall");
  await page.mouse.move(free[0] + 60, free[1] + 30);
  await page.mouse.down();
  await page.mouse.move(free[0] + 60 - 141, free[1] + 30 + 205, { steps: 5 });
  await page.mouse.up();
  await expect("it can be anywhere", async () => {
    const [x, y] = await boxOf("Hall");
    return Math.abs(x - free[0] + 141) <= 4 && Math.abs(y - free[1] - 205) <= 4;
  }, true);
  const corner = await tile("Hall").locator(".corner").boundingBox();
  const size = await boxOf("Hall");
  await page.mouse.move(corner.x + corner.width - 5, corner.y + corner.height - 5);
  await page.mouse.down();
  await page.mouse.move(corner.x + corner.width + 55, corner.y + corner.height + 35, { steps: 5 });
  await page.mouse.up();
  await expect("the corner changes the size", async () => {
    const [, , w, h] = await boxOf("Hall");
    return Math.abs(w - size[2] - 60) <= 4 && Math.abs(h - size[3] - 40) <= 4;
  }, true);
  await page.screenshot({ path: `${here}/dashboards-free.png` });
  await page.mouse.move(size[0] + 60, size[1] + 30);
  await page.mouse.down();
  await page.mouse.move(1390, size[1] + 30, { steps: 5 });
  await page.mouse.up();
  await expect("it cannot leave the page", async () => (([x, , w]) => x + w <= 1400)(await boxOf("Hall")), true);
  await layout.selectOption("grid");
  await expect("the grid is as it was", places, inGrid);
  await page.getByRole("button", { name: "Done" }).click();

  // --- Using it ---

  const lamp = tile("Over the table").getByRole("switch");
  await lamp.click();
  await expect("the lamp is on", () => lamp.getAttribute("aria-checked"), "true");
  await tile("Over the table").getByRole("slider").fill("40");
  await expect("there is no side bar while it is used", () => side.count(), 0);
  await page.getByRole("button", { name: "Edit" }).click();
  await side.getByRole("button", { name: "Downstairs" }).click();
  for (const [scene, isLast] of [["Evening"], ["Cosy", true]]) {
    await dialog.getByLabel("Name of the scene").fill(scene);
    await dialog.getByRole("button", { name: "Save as it is now" }).click();
    await dialog.getByText(`${scene} is now how everything is.`).waitFor();
    if (isLast) await dialog.getByRole("button", { name: "Remove the scene Cosy" }).click();
  }
  await expect("a scene can be removed", () => dialog.getByText("Cosy", { exact: true }).count(), 0);
  await page.screenshot({ path: `${here}/dashboards-scenes.png` });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Done" }).click();

  await lamp.click();
  await tile("Hall").getByRole("switch").click();
  const evening = tile("Light").getByRole("button", { name: "Evening", exact: true });
  await evening.click();
  await expect("the scene is chosen", () => evening.getAttribute("aria-pressed"), "true");
  await expect("the scene turns one lamp on", () => lamp.getAttribute("aria-checked"), "true");
  await expect("and the other off", () => tile("Hall").getByRole("switch").getAttribute("aria-checked"), "false");
  const brightness = () => tile("Over the table").getByRole("slider").inputValue().then(Number);
  await expect("with its brightness", brightness, 40);
  await tile("Light").getByRole("slider", { name: "Brightness" }).fill("50");
  await expect("half of the scene", brightness, 20);
  await tile("Light").getByRole("button", { name: "Save in Evening" }).click();
  await expect("and it can be kept", () => tile("Light").getByRole("button", { name: "Save in Evening" }).count(), 0);
  await expect("the temperature is shown", async () => /\d+(\.\d)?\s*°C/.test(await tile("Warm").innerText()), true);
  await page.screenshot({ path: `${here}/dashboards.png` });
  await page.emulateMedia({ colorScheme: "dark" });
  // The colours of a tile change slowly, so a picture that is taken at once shows half of it.
  await expect("a tile is dark in the dark", () => tile("Warm").locator(".tile").evaluate((found) => getComputedStyle(found).backgroundColor), "rgb(23, 27, 35)");
  await page.screenshot({ path: `${here}/dashboards-dark.png` });
  await page.emulateMedia({ colorScheme: "light" });

  // --- A graph, and changing a tile ---

  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Add a tile" }).click();
  await dialog.getByRole("radio", { name: "A graph" }).check();
  await expect("only numbers can be a line", () => dialog.getByRole("checkbox", { name: /Storyteller/ }).count(), 0);
  for (const name of ["Kitchen temperature", "Hall temperature"]) await dialog.getByRole("checkbox", { name }).check();
  await page.screenshot({ path: `${here}/dashboards-graph-dialog.png` });
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  const graph = tile("Graph");
  await expect("each has a line", () => graph.locator("path.line").count(), 2);
  await expect("with what it was before the page was opened", () =>
    graph.locator("path.line").evaluateAll((lines) => lines.every((line) => line.getAttribute("d").split(/[LHV]/).length > 10)), true);
  await expect("and with a name", async () => /Kitchen temperature \d+.*°C/.test(await graph.innerText()), true);
  await graph.focus();
  await page.keyboard.press("Enter");
  await dialog.getByLabel("Name", { exact: true }).fill("Warmth");
  await dialog.getByRole("checkbox", { name: "Hall temperature" }).uncheck();
  await dialog.getByRole("combobox", { name: "Show the last" }).selectOption("1 hour");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await expect("it has another name, and one line", () => tile("Warmth").locator("path.line").count(), 1);
  await tile("Warm").getByRole("button", { name: "Change this tile" }).click();
  await expect("the form has what the tile is", () => dialog.getByRole("radio", { name: "Kitchen temperature" }).isChecked(), true);
  await dialog.getByLabel("Name", { exact: true }).fill("");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByText("Kitchen temperature").first().waitFor();
  console.log("ok   without a name of its own, it has that of the object");
  await page.getByRole("button", { name: "Done" }).click();
  await page.screenshot({ path: `${here}/dashboards-graph.png` });

  // --- What a flow decides ---

  await page.getByRole("button", { name: "Edit" }).click();
  for (const [kind, name] of [["A button for flows", "Good night"], ["A text from a flow", "Message"]]) {
    await page.getByRole("button", { name: "Add a tile" }).click();
    await dialog.getByRole("radio", { name: kind }).check();
    await expect("it needs a name", () => dialog.getByRole("button", { name: "Add", exact: true }).isDisabled(), true);
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await page.screenshot({ path: `${here}/dashboards-flow-dialog.png` });
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await tile(name).waitFor();
  }
  await page.getByRole("button", { name: "Done" }).click();
  const address = page.url();
  const board = address.split("#/")[1];
  const flow = {
    mixion: "flow", version: 3, name: "Good night",
    draft: {
      nodes: { board: { object: board }, hall: { object: "example-hall/lamp" }, warm: { object: "example-kitchen/temperature" } },
      links: { press: { from: "board.goodNight", to: "hall.toggle" }, tell: { from: "warm.temperature", to: "board.message" } },
      layout: { warm: [0, 0], board: [380, 0], hall: [760, 0] },
    },
    devices: {}, plugins: [], code: {},
  };
  const problemsIn = async () => (await page.locator(".problem").allInnerTexts()).join(" | ");
  await page.goto("http://localhost:7498/apps/flow/");
  await page.locator('input[type="file"]').setInputFiles({ name: "flow.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(flow)) });
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await page.locator("section.node").nth(2).waitFor();
  await page.getByRole("button", { name: "Show all" }).click();
  await page.getByRole("button", { name: "Deploy" }).click();
  await page.getByText("Running", { exact: true }).waitFor();
  await expect("the flow has no problems", problemsIn, "");
  const node = page.locator('[data-node="board"]');
  await expect("the dashboard is a node with its two ports", async () => {
    const text = await node.innerText();
    return [/Good night|goodNight/.test(text), /Message|message/.test(text), /content|rename|press/.test(text)];
  }, [true, true, false]);
  await page.screenshot({ path: `${here}/dashboards-node.png` });
  const flowAddress = page.url();

  await page.goto(address);
  const hall = tile("Hall").getByRole("switch");
  const was = await hall.getAttribute("aria-checked");
  await tile("Good night").getByRole("button", { name: "Good night" }).click();
  await expect("the button turns the lamp, through the flow", () => hall.getAttribute("aria-checked"), was === "true" ? "false" : "true");
  await expect("the text is what the flow says", async () => /\d/.test(await tile("Message").innerText()), true);
  await page.screenshot({ path: `${here}/dashboards-flow.png` });

  await page.getByRole("button", { name: "Edit" }).click();
  await tile("Message").getByRole("button", { name: "Change this tile" }).click();
  await dialog.getByLabel("Name", { exact: true }).fill("Outside the house");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await expect("another name changes no link", async () => /\d/.test(await tile("Outside the house").innerText()), true);
  await tile("Good night").getByRole("button", { name: "Remove this tile" }).click();
  await tile("Good night").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Done" }).click();
  await page.goto(flowAddress);
  await expect("the flow tells about a button that was removed", async () => /goodNight/.test(await problemsIn()), true);
  await page.screenshot({ path: `${here}/dashboards-removed-button.png` });
  await page.goto(address);
  await tile("Light").waitFor();

  // --- A panel ---

  await page.setViewportSize({ width: 1400, height: 1800 });
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Add a tile" }).click();
  await dialog.getByRole("radio", { name: "A panel with other tiles" }).check();
  await expect("a panel needs a name", () => dialog.getByRole("button", { name: "Add", exact: true }).isDisabled(), true);
  await dialog.getByLabel("Name", { exact: true }).fill("Lamps");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await tile("Lamps").getByText("There is nothing in it yet.").waitFor();
  /** Drags a tile until its corner is here. */
  const dragTo = async (name, x, y) => {
    const [fromX, fromY] = await boxOf(name);
    await page.mouse.move(fromX + 60, fromY + 30);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 30, { steps: 8 });
    await page.mouse.up();
  };
  const isAt = async (name, x, y) => {
    const box = await boxOf(name);
    return Math.abs(box[0] - x) <= 3 && Math.abs(box[1] - y) <= 3;
  };
  const isInPanel = async (name) => {
    const [[x, y, w, h], [left, top, width, height]] = [await boxOf(name), await boxOf("Lamps")];
    return x >= left - 1 && y >= top + 64 && x + w <= left + width + 1 && y + h <= top + height + 1;
  };
  const [lightX, lightY] = await boxOf("Light");
  await dragTo("Lamps", lightX, lightY);
  await expect("a panel is moved as any other tile", () => isAt("Lamps", lightX, lightY), true);
  await dragTo("Hall", lightX, lightY + 76);
  await expect("a tile is dragged into it", () => isInPanel("Hall"), true);
  await tile("Over the table").getByRole("button", { name: "Change this tile" }).click();
  await dialog.getByLabel("Where").selectOption({ label: "In Lamps" });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await expect("or put there in its form", () => isInPanel("Over the table"), true);
  await page.screenshot({ path: `${here}/dashboards-panel-edit.png` });
  await page.getByRole("button", { name: "Done" }).click();
  await expect("a panel is closed from the start", () => tile("Hall").count(), 0);
  const closedY = (await boxOf("Light"))[1];
  const title = tile("Lamps").getByRole("button", { name: "Lamps" });
  await title.click();
  await expect("it opens", () => isInPanel("Hall"), true);
  await expect("and moves what is below it", async () => (await boxOf("Light"))[1] > closedY + 76, true);
  const wasOn = await hall.getAttribute("aria-checked");
  await hall.click();
  await expect("what is in it can be used", () => hall.getAttribute("aria-checked"), wasOn === "true" ? "false" : "true");
  await page.screenshot({ path: `${here}/dashboards-panel.png` });
  await page.reload();
  await tile("Lamps").waitFor();
  await expect("this browser remembers that it is open", () => isInPanel("Hall"), true);
  await page.setViewportSize({ width: 390, height: 1400 });
  await expect("it is as wide as a phone", async () => (await isInPanel("Hall")) && (await isInPanel("Over the table")) && (await boxOf("Lamps"))[2] > 330, true);
  await page.screenshot({ path: `${here}/dashboards-panel-phone.png` });
  await title.click();
  await expect("and closes there", () => tile("Hall").count(), 0);
  await page.setViewportSize({ width: 1400, height: 1800 });

  await page.getByRole("button", { name: "Edit" }).click();
  await tile("Hall").focus();
  for (let step = 0; step < 4 && (await isInPanel("Hall")); step++) {
    const was = await boxOf("Hall");
    await page.keyboard.press("ArrowUp");
    await expect("a key moves it up in the panel, or out of it", async () => String(await boxOf("Hall")) !== String(was), true);
  }
  await expect("until it is above the panel", async () => (await boxOf("Hall"))[1] < (await boxOf("Lamps"))[1], true);
  await page.keyboard.press("ArrowDown");
  await expect("and down into it again", () => isInPanel("Hall"), true);

  await layout.selectOption("free");
  await page.locator('[data-look="free"]').waitFor();
  const [panelX, panelY] = await boxOf("Lamps");
  await expect("it is also in a free layout", () => isInPanel("Hall"), true);
  await dragTo("Lamps", panelX + 80, panelY + 40);
  await expect("where it can be anywhere", () => isAt("Lamps", panelX + 80, panelY + 40), true);
  await expect("with what is in it", async () => (await isInPanel("Hall")) && (await isInPanel("Over the table")), true);
  await page.screenshot({ path: `${here}/dashboards-panel-free.png` });
  await layout.selectOption("grid");
  await page.locator('[data-look="grid"]').waitFor();
  await tile("Lamps").getByRole("button", { name: "Remove this tile" }).click();
  await tile("Lamps").waitFor({ state: "detached" });
  await expect("its tiles stay when it is removed", async () => [await tile("Hall").count(), await tile("Over the table").count()], [1, 1]);
  await page.getByRole("button", { name: "Done" }).click();

  // --- A phone ---

  await page.setViewportSize({ width: 390, height: 800 });
  await page.reload();
  await tile("Light").waitFor();
  await expect("nothing is wider than a phone", () => page.evaluate(() => document.documentElement.scrollWidth <= 390), true);
  await expect("the order is the same", async () => {
    const found = await page.locator("[data-tile]").evaluateAll((tiles) => tiles.map((tile) => [tile.getBoundingClientRect().y, tile.innerText]));
    return found.sort(([a], [b]) => a - b)[0][1].includes("Kitchen temperature");
  }, true);
  await page.screenshot({ path: `${here}/dashboards-phone.png`, fullPage: true });
  await page.setViewportSize({ width: 1400, height: 900 });

  page.on("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Edit" }).click();
  await tile("Hall").focus();
  await page.keyboard.press("Delete");
  await tile("Hall").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Remove this dashboard" }).click();
  await page.getByText("There are no dashboards yet.").waitFor();
  console.log("ok   tiles and the dashboard are removed");
  if (errors.length > 0) throw new Error("The page had errors, see below");
} catch (error) {
  console.log("FAILED", error.message, mixion.out.slice(-800));
  await page?.screenshot({ path: `${here}/failed.png` });
  process.exitCode = 1;
} finally {
  console.log("page errors:", errors);
  await browser?.close();
  for (const { program } of programs.reverse()) {
    try {
      execSync(process.platform === "win32" ? `taskkill /PID ${program.pid} /T /F` : `kill ${program.pid}`, { stdio: "ignore" });
    } catch {} // It has ended already.
  }
  await sleep(1000);
  rmSync(data, { recursive: true, force: true });
}
