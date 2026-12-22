// The microphone and the speaker of a browser on every page: turned on in Settings, then a button that
// talks with an agent on any page, the tile on a dashboard, the flows that listen, two tabs, and another
// browser with the profile User. The models are pretended, also those for speech.
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { here } from "./place.mjs";

const textOf = (content) => (typeof content === "string" ? content : (content ?? []).map(({ text = "" }) => text).join(""));
/** The questions of each conversation that the model was asked, the latest last. */
const asked = [];
/** It takes about 20 seconds to read aloud. */
const STORY = "Once there was a lamp that was afraid of the dark. ".repeat(8);
createServer(async (request, response) => {
  if (request.url === "/v1/models") {
    response.writeHead(200, { "content-type": "application/json" });
    return response.end(JSON.stringify({ data: [{ id: "tester", name: "Tester", context_length: 60000 }] }));
  }
  if (request.url !== "/v1/chat/completions") return response.writeHead(404).end();
  let body = "";
  for await (const chunk of request) body += chunk;
  const { messages } = JSON.parse(body);
  const at = messages.findLastIndex(({ role }) => role === "user");
  asked.push(messages.filter(({ role }) => role === "user").map(({ content }) => textOf(content)));
  const results = messages.slice(at + 1).filter(({ role }) => role === "tool").map(({ content }) => textOf(content));
  const send = (delta, finish_reason = null) =>
    response.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "tester", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  const renames = /new name/.test(textOf(messages[at].content));
  const step = renames && [
    () => ["mixion_find", { words: "kitchen" }],
    () => ["mixion_call", { object: JSON.parse(results[0]).find(({ object }) => object.startsWith("plugin-dashboard/")).object, name: "rename", args: { name: "Kitchen wall" } }],
  ][results.length];
  if (step) {
    const [name, args] = step();
    send({ tool_calls: [{ index: 0, id: `call_${asked.length}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
    send({}, "tool_calls");
  } else {
    const isLong = /story/.test(textOf(messages[at].content));
    send({ content: renames ? "It has a **new** name now." : isLong ? STORY : `It is **twelve** degrees, answer ${asked.length}.` });
    send({}, "stop");
  }
  response.end("data: [DONE]\n\n");
}).listen(7497, "127.0.0.1");

process.env.MODEL_URL = "http://127.0.0.1:7497";
const stage = await import("./stage.mjs");
const check = (name, isTrue, detail = "") => {
  console.log(isTrue ? "ok    " : "WRONG ", name, isTrue ? "" : detail);
  if (!isTrue) process.exitCode = 1;
};
const HOME = "http://localhost:7498/";
const folder = `${stage.data}/speech`;
mkdirSync(folder, { recursive: true });

/** Takes the place of the microphone, with a tone. */
function pretendMicrophone() {
  if (!navigator.mediaDevices) return; // Such as an empty page.
  window.opened = 0;
  navigator.mediaDevices.getUserMedia = async () => {
    window.opened++;
    const context = new AudioContext();
    const tone = new OscillatorNode(context, { frequency: 200 });
    const output = context.createMediaStreamDestination();
    tone.connect(output);
    tone.start();
    return output.stream;
  };
}
/** Holds a button in a page or a frame, as somebody who says this. */
async function say(page, place, text) {
  writeFileSync(`${folder}/heard.txt`, text);
  await place.getByRole("button", { name: /Hold to talk|Wait|Speak now/ }).hover();
  await page.mouse.down();
  await place.getByText("Speak now").first().waitFor();
  await stage.sleep(700); // How long somebody speaks.
  await page.mouse.up();
}

await stage.play(async () => {
  const { page } = stage;
  const context = page.context();
  await context.addInitScript(pretendMicrophone);
  await page.getByLabel("Name").first().fill("House");
  await page.getByLabel("Model").selectOption({ label: "Real: the first model it has" });
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByLabel("Message").waitFor();

  const speech = stage.run("scripts/agentScripts/speech.ts", folder);
  await page.goto(`${HOME}#/home/clients`);
  await page.locator("[data-request]").getByRole("button", { name: "Approve", exact: true }).click();
  for (const end = Date.now() + 20_000; !speech.text.includes("Both are shared"); await stage.sleep(50)) {
    if (Date.now() > end) throw new Error(`No speech: ${speech.text}`);
  }

  // --- Settings ---

  const corner = page.getByRole("navigation", { name: "Apps" });
  const button = corner.getByRole("button", { name: /Hold to talk/ });
  const beside = page.getByRole("region", { name: "What was said" });
  const enter = async (page) => {
    await page.goto(`${HOME}#/home/settings`);
    await page.getByLabel("Use the microphone").waitFor();
  };
  await enter(page);
  check("there is no button before it is turned on", (await button.count()) === 0);
  await page.getByLabel("Use the microphone").check();
  await page.getByLabel("Name", { exact: true }).fill("Tablet in the kitchen");
  await page.keyboard.press("Tab");
  await page.getByText("Flows know it as “Tablet in the kitchen”").waitFor();
  check("the browser was asked for the microphone at once", (await page.evaluate(() => window.opened)) === 1);
  const partner = page.getByLabel("The button talks with");
  check("it talks with the agent", (await partner.locator("option:checked").innerText()) === "House");
  await page.getByRole("button", { name: "Test the speaker" }).click();
  await page.getByText("Playing.").waitFor();
  await page.screenshot({ path: `${here}/talk-settings.png` });

  // --- The button, while a dashboard is shown ---

  await corner.getByRole("link", { name: "Dashboards" }).click();
  const app = page.frameLocator('iframe[title="Dashboards"]');
  await app.getByRole("button", { name: "New dashboard" }).click();
  await app.getByPlaceholder("Name of the dashboard").fill("Kitchen");
  await page.keyboard.press("Enter");
  await app.getByRole("button", { name: "Add a tile" }).waitFor();
  await say(page, corner, "How warm is it outside?");
  await beside.getByText("It is twelve degrees, answer 1.").waitFor();
  check("what was heard is shown", await beside.getByText("How warm is it outside?").isVisible());
  await beside.getByRole("button", { name: "Be silent" }).waitFor();
  check("the answer is read aloud", true);
  await page.screenshot({ path: `${here}/talk-answer.png` });
  await beside.getByRole("button", { name: "Be silent" }).click();
  await beside.getByRole("button", { name: "Be silent" }).waitFor({ state: "detached" });
  check("and can be made silent", true);

  await say(page, corner, "Give it a new name");
  const request = beside.getByRole("group");
  await request.getByRole("button", { name: "Yes", exact: true }).waitFor();
  check("it goes on with the same conversation", asked.at(-1).length === 2, JSON.stringify(asked.at(-1)));
  await page.screenshot({ path: `${here}/talk-request.png` });
  await request.getByRole("button", { name: "Yes", exact: true }).click();
  await beside.getByText("It has a new name now.").waitFor();
  await app.getByRole("heading", { name: "Kitchen wall" }).or(app.getByRole("link", { name: "Kitchen wall" })).first().waitFor();
  check("a yes beside the button is enough", true);

  await button.click();
  await beside.getByText("Hold the button while you speak").waitFor();
  check("a short press tells what to do", true);
  await beside.getByRole("link", { name: "Open in Chat" }).click();
  const chat = page.frameLocator('iframe[title="Chat"]');
  await chat.getByText("Give it a new name").first().waitFor();
  check("the conversation is in Chat", (await chat.locator(".message.user").count()) === 2);
  await beside.waitFor({ state: "detached" });
  check("what was said is only shown in Chat then", true);
  await button.click();
  await beside.getByRole("button", { name: "Close" }).click();
  check("what was said can be closed", (await beside.count()) === 0);

  // --- One voice at a time ---

  const silence = (place) => place.getByRole("button", { name: "Be silent" });
  const appears = (place) => silence(place).waitFor({ timeout: 2500 }).then(() => true, () => false);
  await say(page, chat, "Tell me a story");
  await silence(chat).waitFor();
  check("what is asked in Chat is only read by Chat", !(await appears(beside)));
  check("and nothing is shown beside the button", (await beside.count()) === 0);
  await silence(chat).click();
  await silence(chat).waitFor({ state: "detached" });
  check("and Chat can stop it", true);

  await corner.getByRole("link", { name: "Dashboards" }).click();
  await say(page, corner, "Tell me another story");
  await silence(beside).waitFor();
  await beside.getByRole("link", { name: "Open in Chat" }).click();
  check("Chat can stop what another page reads", await appears(chat));
  await stage.sleep(1500);
  check("which goes on until then, and is not shown there too", (await silence(chat).isVisible()) && (await beside.count()) === 0);
  await silence(chat).click();
  await silence(chat).waitFor({ state: "detached" });
  check("and then it is silent", true);

  const count = asked.length;
  await chat.getByLabel("Message").fill("Write me a story");
  await page.keyboard.press("Enter");
  while (asked.length === count) await stage.sleep(50);
  check("nobody reads the answer to what is written in Chat", !(await appears(chat)));
  check("and it is not shown beside the button", (await beside.count()) === 0);

  // --- A new conversation ---

  await corner.getByRole("link", { name: "Dashboards" }).click();
  await button.click();
  await beside.getByRole("button", { name: "New conversation" }).click();
  await beside.getByText("What you say next begins a new conversation").waitFor();
  await page.screenshot({ path: `${here}/talk-new.png` });
  await say(page, corner, "What is the time?");
  await beside.getByText(/It is twelve degrees/).waitFor();
  check("a new conversation begins when somebody wants it", asked.at(-1).length === 1, JSON.stringify(asked.at(-1)));
  await say(page, corner, "And now?");
  while (asked.at(-1).length === 1) await stage.sleep(50);
  check("and goes on", asked.at(-1).length === 2, JSON.stringify(asked.at(-1)));
  await beside.getByRole("button", { name: "Close" }).click();

  // --- The tile ---

  await corner.getByRole("link", { name: "Dashboards" }).click();
  await app.getByRole("button", { name: "Add a tile" }).click();
  const dialog = app.getByRole("dialog");
  await dialog.getByLabel("Search for objects").fill("House");
  await dialog.getByRole("radio", { name: "House" }).check();
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await app.getByRole("button", { name: "Done" }).click();
  const tile = app.locator(".tile");
  await say(page, tile, "And in the garden?");
  await tile.getByText(/It is twelve degrees/).waitFor();
  check("a tile has a conversation of its own", asked.at(-1).length === 1, JSON.stringify(asked.at(-1)));
  check("and nothing is shown beside the other button", (await beside.count()) === 0);
  await page.screenshot({ path: `${here}/talk-tile.png` });

  // --- Flows ---

  await enter(page);
  await partner.selectOption("");
  await button.hover();
  await page.mouse.down();
  await beside.getByText("No flow listens to this browser").waitFor();
  await page.mouse.up();
  check("without a flow that listens, it says so", true);
  const before = asked.length;
  await partner.selectOption({ label: "House" });

  // --- Two tabs ---

  const second = await context.newPage();
  second.setDefaultTimeout(20_000);
  await enter(second);
  await second.getByText("where MiXion was opened first").waitFor();
  check("a second tab tells that the first one has the station", true);
  await say(second, second.getByRole("navigation", { name: "Apps" }), "Is it raining?");
  await second.getByRole("region", { name: "What was said" }).getByText(/It is twelve/).waitFor();
  check("but its button works", asked.length === before + 1);
  await page.goto("about:blank");
  await second.getByText("Flows know it as").waitFor();
  check("it takes over when the first is closed", (await second.getByText("where MiXion was opened first").count()) === 0);
  await second.close();

  // --- Somebody with the profile User, on a page as narrow as a phone ---

  await page.goto(`${HOME}#/home/clients`);
  const phone = await (await context.browser().newContext({ viewport: { width: 390, height: 780 } })).newPage();
  phone.setDefaultTimeout(20_000);
  phone.on("pageerror", (error) => check("the phone has no errors", false, error.stack));
  await phone.addInitScript(pretendMicrophone);
  await phone.goto(`${HOME}#/home/settings`);
  const wanted = page.locator("[data-request]");
  await wanted.waitFor();
  check("it asks to be a user", await wanted.getByRole("radio", { name: /^User/ }).isChecked());
  await wanted.getByRole("button", { name: "Approve", exact: true }).click();
  await phone.getByLabel("Use the microphone").check();
  await phone.getByText("Flows know it as").waitFor();
  await say(phone, phone.getByRole("navigation", { name: "Apps" }), "Good evening");
  await phone.getByRole("region", { name: "What was said" }).getByText(/It is twelve/).waitFor();
  check("a user can talk with an agent", true);
  await phone.screenshot({ path: `${here}/talk-phone.png` });

  await phone.getByLabel("Use the microphone").uncheck();
  await phone.getByRole("button", { name: "Hold to talk" }).waitFor({ state: "detached" });
  check("the button goes away when it is turned off", true);
});
