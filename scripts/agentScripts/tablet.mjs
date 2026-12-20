// A tablet in the kitchen, with the profile User and only touch: a dashboard with scenes, the temperature,
// the humidity and an agent, also with a line for each lamp, lying and standing. The models are pretended, also those for speech.
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { here } from "./place.mjs";

const ANSWER = "It is twenty-one degrees in the kitchen, and the humidity is forty-three percent. ";
createServer(async (request, response) => {
  if (request.url === "/v1/models") {
    response.writeHead(200, { "content-type": "application/json" });
    return response.end(JSON.stringify({ data: [{ id: "tester", name: "Tester", context_length: 60000 }] }));
  }
  if (request.url !== "/v1/chat/completions") return response.writeHead(404).end();
  for await (const _ of request); // What is asked does not matter.
  for (const [delta, finish_reason] of [[{ content: ANSWER.repeat(3) }, null], [{}, "stop"]]) {
    response.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "tester", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  }
  response.end("data: [DONE]\n\n");
}).listen(7497, "127.0.0.1");

process.env.MODEL_URL = "http://127.0.0.1:7497";
const stage = await import("./stage.mjs");
const HOME = "http://localhost:7498/";
const folder = `${stage.data}/speech`;
mkdirSync(folder, { recursive: true });
writeFileSync(`${folder}/heard.txt`, "How warm is it here?");
const check = (name, isTrue, detail = "") => {
  console.log(isTrue ? "ok    " : "WRONG ", name, isTrue ? "" : detail);
  if (!isTrue) process.exitCode = 1;
};
/** Waits until it is true, and tells what it was if that does not happen. */
async function becomes(name, read, isRight) {
  let found;
  for (const end = Date.now() + 8000; Date.now() < end; await stage.sleep(50)) {
    found = await read();
    if (isRight(found)) return check(name, true);
  }
  check(name, false, JSON.stringify(found));
}

/** Takes the place of the microphone, with a tone. */
function pretendMicrophone() {
  if (!navigator.mediaDevices) return;
  navigator.mediaDevices.getUserMedia = async () => {
    const context = new AudioContext();
    const tone = new OscillatorNode(context, { frequency: 200 });
    const output = context.createMediaStreamDestination();
    tone.connect(output);
    tone.start();
    return output.stream;
  };
}

// What is left of a Galaxy Tab A9+ below the bar of Android, when MiXion is an app.
const LYING = { width: 1280, height: 752 };
const STANDING = { width: 800, height: 1232 };

await stage.play(async () => {
  const { page } = stage;
  await page.getByLabel("Name").first().fill("House");
  await page.getByLabel("Model").selectOption({ label: "Real: the first model it has" });
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByLabel("Message").waitFor();

  const speech = stage.run("scripts/agentScripts/speech.ts", folder);
  const kitchen = stage.run("scripts/agentScripts/kitchen.ts");
  await page.goto(`${HOME}#/home/devices`);
  for (const [program, name, done] of [[speech, "Pretended speech", "Both are shared"], [kitchen, "Pretended kitchen", "The kitchen is shared"]]) {
    await page.locator("[data-request]").filter({ hasText: name }).getByRole("button", { name: "Approve", exact: true }).click();
    for (const end = Date.now() + 20_000; !program.text.includes(done); await stage.sleep(50)) {
      if (Date.now() > end) throw new Error(`${name}: ${program.text}`);
    }
  }
  const lamps = () => JSON.parse(kitchen.text.trim().split("\n").findLast((line) => line.startsWith("{")) ?? "{}");

  // --- The administrator makes the dashboard, on a computer ---

  await page.goto(`${HOME}apps/dashboard/`);
  const side = page.getByLabel("Dashboards and scenes");
  const dialog = page.getByRole("dialog");
  const closed = () => dialog.waitFor({ state: "detached" });
  await side.getByRole("button", { name: "New group" }).click();
  await dialog.getByLabel("Name", { exact: true }).fill("Light in the kitchen");
  for (const name of ["Kitchen table", "Kitchen counter"]) await dialog.getByRole("checkbox", { name }).check();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await closed();
  await side.getByRole("button", { name: "Light in the kitchen" }).click();
  for (const scene of ["Evening", "Dinner", "Cooking", "Night"]) {
    await dialog.getByLabel("Name of the scene").fill(scene);
    await dialog.getByRole("button", { name: "Save as it is now" }).click();
    await dialog.getByText(`${scene} is now how everything is.`).waitFor();
  }
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await closed();
  await side.getByRole("button", { name: "New dashboard" }).click();
  await page.getByPlaceholder("Name of the dashboard").fill("Kitchen");
  await page.keyboard.press("Enter");
  for (const name of ["Light in the kitchen", "Kitchen table", "Kitchen temperature", "Kitchen humidity", "House"]) {
    await page.getByRole("button", { name: "Add a tile" }).click();
    await dialog.getByLabel("Search for objects").fill(name);
    await dialog.getByRole("radio", { name }).check();
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await closed();
    await page.getByRole("group", { name, exact: true }).waitFor();
  }
  await page.getByRole("button", { name: "Done" }).click();

  // --- The tablet asks for approval, and is a user ---

  await page.goto(`${HOME}#/home/devices`);
  const context = await page.context().browser().newContext({
    viewport: LYING, screen: LYING, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true, colorScheme: "dark",
    userAgent: "Mozilla/5.0 (Linux; Android 16; SM-X210) AppleWebKit/537.36 Chrome/159.0.0.0 Safari/537.36",
  });
  await context.addInitScript(pretendMicrophone);
  const tablet = await context.newPage();
  tablet.setDefaultTimeout(20_000);
  tablet.on("pageerror", (error) => check("the tablet has no errors", false, error.stack));
  await tablet.goto(`${HOME}#/home/settings`);
  const wanted = page.locator("[data-request]");
  await wanted.waitFor();
  check("it asks to be a user", await wanted.getByRole("radio", { name: /^User/ }).isChecked());
  await wanted.getByRole("button", { name: "Approve", exact: true }).click();
  await tablet.getByLabel("Use the microphone").check();
  await tablet.getByText("Flows know it as").waitFor();

  await tablet.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Dashboards" }).tap();
  const app = tablet.frameLocator('iframe[title="Dashboards"]');
  const tile = (name) => app.getByRole("group", { name, exact: true });
  const light = tile("Light in the kitchen");
  await light.waitFor();
  check("a user cannot change the dashboard", (await app.getByRole("button", { name: "Edit" }).count()) === 0);
  check("or the groups", (await app.getByRole("button", { name: "New group" }).count()) === 0);
  // What an administrator sees of the same dashboard meanwhile.
  await page.goto(`${HOME}apps/dashboard/`);
  const save = { name: "Save in Evening" };
  const theirs = page.getByRole("group", { name: "Light in the kitchen", exact: true });
  await theirs.waitFor();
  await page.getByRole("button", { name: "Edit" }).click();
  check("an administrator can change the groups", (await page.getByRole("button", { name: "New group" }).count()) === 1);
  await page.getByRole("button", { name: "Done" }).click();

  /** A finger on a slider, this far from its left end. */
  async function slide(name, part, place = light) {
    const slider = place.getByRole("slider", { name, exact: true });
    await slider.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await slider.boundingBox();
    await tablet.touchscreen.tap(x + width * part, y + height / 2);
    return slider;
  }
  /** What is cut off, since a tile hides what it has no room for. */
  const cutOff = (place) =>
    place.locator(".tile").evaluateAll((tiles) =>
      tiles.filter((tile) => tile.scrollHeight > tile.clientHeight + 1).map((tile) => `${tile.querySelector("strong")?.innerText}: ${tile.scrollHeight} of ${tile.clientHeight}`),
    );
  const fits = async (how, place = app) => {
    const missing = await cutOff(place);
    check(`every tile has room for what it shows, ${how}`, missing.length === 0, missing.join(", "));
    const isWide = await place.locator("body").evaluate((body) => body.ownerDocument.documentElement.scrollWidth > body.ownerDocument.defaultView.innerWidth);
    check(`nothing is wider than the page, ${how}`, !isWide);
  };

  // --- What the plan asks for ---

  await becomes("the temperature is shown", () => tile("Kitchen temperature").innerText(), (text) => /21\.4\s*°C/.test(text));
  await becomes("the humidity is shown", () => tile("Kitchen humidity").innerText(), (text) => /43\s*%/.test(text));
  await fits("lying");
  await tablet.screenshot({ path: `${here}/tablet-lying.png` });
  const small = await app.locator(".dashboard").evaluate((page) =>
    [...page.querySelectorAll("button, input, select, nav a")].filter((one) => one.getClientRects().length > 0 && one.getBoundingClientRect().height < 44).map((one) => one.ariaLabel || one.innerText),
  );
  check("everything is large enough for a finger", small.length === 0, small.join(", "));
  const digits = await tile("Kitchen temperature").locator(".big").evaluate((value) => Number.parseFloat(getComputedStyle(value).fontSize));
  check("a value fills its tile", digits > 64, `${digits}`);

  // --- Only the dashboard ---

  const icons = tablet.getByRole("navigation", { name: "Apps" });
  const dot = app.getByRole("img", { name: "Connected" });
  check("the line at the bottom tells about the connection", (await dot.count()) === 0);
  await app.getByRole("button", { name: "Only the dashboard" }).tap();
  await icons.waitFor({ state: "hidden" });
  await dot.waitFor();
  check("the apps can be hidden, and a dot tells about the connection", true);
  await fits("without the apps");
  const wide = await app.locator(".dashboard").evaluate((page) => page.clientWidth);
  check("the dashboard then has the whole page", wide === LYING.width, `${wide}`);
  await tablet.screenshot({ path: `${here}/tablet-alone.png` });
  await tablet.reload();
  await light.waitFor();
  await icons.waitFor({ state: "hidden" });
  check("the tablet remembers it", true);
  await tablet.goto(`${HOME}#/home/settings`);
  await icons.waitFor();
  check("but other apps have the icons", true);
  await icons.getByRole("link", { name: "Dashboards" }).tap();
  await icons.waitFor({ state: "hidden" });
  await app.getByRole("button", { name: "Show the apps" }).tap();
  await icons.waitFor();
  check("and they can be shown again", true);

  await tile("Kitchen table").getByRole("switch").tap();
  await becomes("a finger turns a lamp off", lamps, ({ table }) => table?.on === false);
  await light.getByRole("button", { name: "Evening", exact: true }).tap();
  await becomes("a scene turns it on again", lamps, ({ table, counter }) => table.on && !counter.on && table.brightness === 60 && table.colorTemperature === 2700);

  const brightness = await slide("Brightness", 0.5);
  await becomes("the brightness follows the slider", async () => [Number(await brightness.inputValue()), lamps().table.brightness], ([percent, is]) => percent > 40 && percent < 60 && is === Math.round((60 * percent) / 100));
  const warmth = await slide("Colour temperature", 0.8);
  await becomes("and so does the colour temperature", async () => [Number(await warmth.inputValue()), lamps().table.colorTemperature], ([kelvin, is]) => kelvin > 5000 && is === kelvin);
  check("a lamp that is off in the scene stays off", lamps().counter.on === false);
  await theirs.getByRole("button", save).waitFor();
  await fits("with a button to save the scene", page);
  check("a user is not offered to save the scene", (await light.getByRole("button", save).count()) === 0);
  await fits("with a scene that was changed");
  await tablet.screenshot({ path: `${here}/tablet-changed.png` });
  await light.getByRole("button", { name: "Evening", exact: true }).tap();
  await becomes("the scene can be chosen again", lamps, ({ table }) => table.brightness === 60 && table.colorTemperature === 2700);

  // --- A line for each lamp, when an administrator has chosen it ---

  const line = (key) => light.locator(`[data-member$="/${key}"]`);
  const valueOf = (place) => () => place.getByRole("slider").inputValue().then(Number);
  check("the lamps have no lines from the start", (await light.locator("[data-member]").count()) === 0);
  await page.getByRole("button", { name: "Edit" }).click();
  await side.getByRole("button", { name: "Light in the kitchen" }).click();
  const choice = dialog.getByLabel("Show each device in the tile");
  check("which is chosen in the group", !(await choice.isChecked()));
  await choice.check();
  await page.screenshot({ path: `${here}/tablet-group.png` });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await closed();
  await page.getByRole("button", { name: "Done" }).click();
  await line("table").waitFor();
  await becomes("a lamp that is off has the brightness 0", valueOf(line("counter")), (value) => value === 0);
  await becomes("and one that is on its own", valueOf(line("table")), (value) => value === 60);
  await line("table").getByRole("switch").tap();
  await becomes("a lamp can be turned off in its line", lamps, ({ table }) => !table.on && table.brightness === 60);
  await becomes("its own tile then has the brightness 0", valueOf(tile("Kitchen table")), (value) => value === 0);
  await theirs.getByRole("button", save).waitFor();
  check("and the scene can be saved by those who may", true);
  await line("counter").getByRole("switch").tap();
  await becomes("a lamp that is turned on has its brightness again", valueOf(line("counter")), (value) => value === 100);
  const group = await slide("Brightness", 0.5);
  await becomes("it follows the slider of the group", async () => [Number(await group.inputValue()), lamps().counter.brightness], ([percent, is]) => percent > 40 && percent < 60 && is === percent);
  check("and the one that was turned off stays off", lamps().table.on === false);
  await slide("brightness of Kitchen counter", 0.9, line("counter"));
  await becomes("a lamp can have a brightness of its own", lamps, ({ counter }) => counter.brightness > 80);
  await fits("with a line for each lamp");
  await page.getByRole("button", { name: "Edit" }).click();
  await theirs.focus();
  for (const _ of [1, 2]) await page.keyboard.press("Shift+ArrowDown");
  await page.getByRole("button", { name: "Done" }).click();
  await becomes("a higher tile has room for all of it", () => light.locator(".inside").evaluate((inside) => inside.scrollHeight - inside.clientHeight), (more) => more <= 0);
  await tablet.screenshot({ path: `${here}/tablet-lamps.png` });
  await light.getByRole("button", { name: "Evening", exact: true }).tap();
  await becomes("the scene brings everything back", lamps, ({ table, counter }) => table.on && table.brightness === 60 && !counter.on);
  await slide("brightness of Kitchen counter", 0.5, line("counter"));
  await becomes("the slider of a lamp that is off turns it on", lamps, ({ counter }) => counter.on && counter.brightness > 40 && counter.brightness < 60);
  await slide("brightness of Kitchen counter", 0.002, line("counter"));
  await becomes("and turns it off at 0, where it remembers its brightness", lamps, ({ counter }) => !counter.on && counter.brightness > 40);
  await light.getByRole("button", { name: "Evening", exact: true }).tap();

  // --- A finger that is held on the tile of the agent ---

  const house = tile("House");
  const { x, y, width, height } = await house.getByRole("button", { name: "Hold to talk" }).boundingBox();
  const fingers = await context.newCDPSession(tablet);
  await fingers.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x + width / 2, y: y + height / 2 }] });
  await house.getByText("Speak now").first().waitFor();
  await stage.sleep(700); // How long somebody speaks.
  await fingers.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await house.getByText(/It is twenty-one degrees/).waitFor();
  check("the agent answers in its tile", true);
  await house.getByRole("button", { name: "Be silent" }).waitFor();
  check("and the answer is read aloud", true);
  await fits("with an answer");
  await tablet.screenshot({ path: `${here}/tablet-answer.png` });
  await house.getByRole("button", { name: "Be silent" }).tap();
  await house.getByRole("button", { name: "Be silent" }).waitFor({ state: "detached" });
  check("and a finger can stop it", true);

  // --- Standing, and opened again ---

  await tablet.setViewportSize(STANDING);
  await light.getByRole("button", { name: "Night", exact: true }).waitFor();
  await fits("standing");
  await tablet.screenshot({ path: `${here}/tablet-standing.png` });
  await tablet.setViewportSize(LYING);
  await tablet.reload();
  await light.waitFor();
  await becomes("the same dashboard is there after a reload", () => tile("Kitchen temperature").innerText(), (text) => /21\.4/.test(text));
});
