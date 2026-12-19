// Two people: one with the profile User, who can use a dashboard but not change it, also not by asking an
// agent, and then the same one as a developer. With Pi and a pretended model.
import { createServer } from "node:http";
import { here } from "./place.mjs";

const textOf = (content) => (typeof content === "string" ? content : (content ?? []).map(({ text = "" }) => text).join(""));
const CONTENT = { look: "grid", tiles: { note: { kind: "note" } }, grid: {}, free: {} };
/** What the model does with each question: find something, change it, and tell what the tool said. */
const QUESTIONS = {
  "lamp on": ["garden lamp", (object) => ["mixion_set", { object, name: "on", value: true }]],
  tiles: ["hallway", (object) => ["mixion_set", { object, name: "content", value: CONTENT }]],
  "new name": ["hallway", (object) => ["mixion_call", { object, name: "rename", args: { name: "Hallway by the door" } }]],
};

let asked = 0;
createServer(async (request, response) => {
  if (request.url === "/v1/models") {
    response.writeHead(200, { "content-type": "application/json" });
    return response.end(JSON.stringify({ data: [{ id: "tester", name: "Tester", context_length: 60000 }] }));
  }
  if (request.url !== "/v1/chat/completions") return response.writeHead(404).end();
  let body = "";
  for await (const piece of request) body += piece;
  const { messages } = JSON.parse(body);
  const at = messages.findLastIndex(({ role }) => role === "user");
  const question = textOf(messages[at].content);
  const results = messages.slice(at + 1).filter(({ role }) => role === "tool").map(({ content }) => textOf(content));
  const [words, change] = Object.entries(QUESTIONS).find(([part]) => question.includes(part))[1];
  const send = (delta, finish_reason = null) =>
    response.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "tester", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  const step = [() => ["mixion_find", { words }], () => change(JSON.parse(results[0])[0].object)][results.length];
  if (step) {
    const [name, args] = step();
    send({ tool_calls: [{ index: 0, id: `call_${++asked}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
    send({}, "tool_calls");
  } else {
    send({ content: `To "${question}", the tool said: ${results.at(-1)}` });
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
const DASHBOARDS = `${HOME}apps/dashboard/`;

await stage.play(async () => {
  const { page } = stage;
  await page.getByLabel("Model").selectOption({ label: "Real: the first model it has" });
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByLabel("Message").waitFor();

  await page.goto(DASHBOARDS);
  await page.getByRole("button", { name: "New dashboard" }).click();
  await page.getByPlaceholder("Name of the dashboard").fill("Hallway");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Add a tile" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Search for objects").fill("Garden lamp");
  await dialog.getByRole("radio", { name: "Garden lamp" }).check();
  await dialog.getByLabel("Name", { exact: true }).fill("Lamp");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Done" }).click();
  check("the administrator can edit", (await page.getByRole("button", { name: "Edit" }).count()) === 1);

  // --- Another browser is approved, as a user ---

  const context = await page.context().browser().newContext({ viewport: { width: 1200, height: 1000 } });
  const other = await context.newPage();
  other.setDefaultTimeout(20_000);
  other.on("pageerror", (error) => check("the other browser has no errors", false, error.stack));
  await other.goto(HOME);
  await page.goto(HOME);
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();
  await page.getByRole("link", { name: /Devices/ }).click();
  const request = page.locator("[data-request]");
  await request.waitFor();
  const uid = await request.getAttribute("data-request");
  check("a browser asks to be a user", await request.getByRole("radio", { name: /^User/ }).isChecked());
  await page.screenshot({ path: `${here}/profiles-request.png`, fullPage: true });
  await request.getByRole("button", { name: "Approve", exact: true }).click();
  await request.waitFor({ state: "detached" });
  await other.getByRole("navigation", { name: "Apps" }).waitFor();

  async function become(profile) {
    const device = page.locator(`[data-device="${uid}"]`);
    await device.getByRole("button", { name: "Change…" }).click();
    await device.getByRole("radio", { name: new RegExp(`^${profile}`) }).check();
    await device.getByRole("button", { name: "Save" }).click();
    await device.getByRole("button", { name: "Change…" }).waitFor();
  }
  async function openDashboard() {
    await other.goto(DASHBOARDS);
    const named = other.getByLabel("Dashboards and scenes").getByRole("link", { name: /Hallway/ });
    await named.or(other.getByLabel("Dashboards and scenes").getByRole("button", { name: /Hallway/ })).first().click();
    await other.getByRole("group", { name: "Lamp", exact: true }).waitFor();
  }
  /** Each question is in a conversation of its own. */
  async function ask(text) {
    await other.goto("http://localhost:7498/apps/chat/#/new");
    await other.reload();
    await other.getByLabel("Message").fill(text);
    await other.keyboard.press("Enter");
  }
  const answer = async (text) => {
    const found = other.getByText(`To "${text}", the tool said:`).last();
    await found.waitFor();
    return found.innerText();
  };

  await openDashboard();
  check("a user cannot edit", (await other.getByRole("button", { name: "Edit" }).count()) === 0);
  const lamp = other.getByRole("group", { name: "Lamp", exact: true }).getByRole("switch");
  await lamp.click();
  await other.waitForFunction(() => document.querySelector('[role="switch"]').getAttribute("aria-checked") === "true");
  await lamp.click();
  await other.waitForFunction(() => document.querySelector('[role="switch"]').getAttribute("aria-checked") === "false");
  check("a user can use it", true);
  await other.screenshot({ path: `${here}/profiles-user.png` });

  await ask("Turn the lamp on");
  check("an agent uses things for a user", /Done\. Garden lamp was told: on = true/.test(await answer("Turn the lamp on")));
  await ask("Change the tiles");
  const refused = await answer("Change the tiles");
  check("but cannot change the dashboard", /Whoever asks you may not change what is in Hallway/.test(refused), refused);
  check("and nobody is asked about it", (await other.locator(".request").count()) === 0);
  await other.screenshot({ path: `${here}/profiles-refused.png` });

  // --- The same browser, as a developer ---

  await become("Developer");
  await ask("Give it a new name");
  const question = other.locator(".request");
  await question.getByText(/Call Hallway: rename/).waitFor();
  check("a developer is asked first", true);
  await other.screenshot({ path: `${here}/profiles-asked.png` });
  await question.getByRole("button", { name: "Yes", exact: true }).click();
  check("and then it is done", /Done\./.test(await answer("Give it a new name")));
  await openDashboard();
  check("the dashboard has its new name", (await other.getByText("Hallway by the door").count()) > 0);
  check("a developer can edit", (await other.getByRole("button", { name: "Edit" }).count()) === 1);

  await ask("Change the tiles");
  await question.getByText(/Set Hallway by the door: content/).waitFor();
  await become("User");
  await question.getByRole("button", { name: "Yes", exact: true }).click();
  const late = await answer("Change the tiles");
  check("a permission that is lost while it waits counts at once", !/Done\./.test(late) && /permission|may not/.test(late), late);
  await openDashboard();
  check("the tiles are as they were", (await other.getByRole("group", { name: "Lamp", exact: true }).count()) === 1);

  // --- An agent with permissions of its own ---

  await page.getByRole("link", { name: "Flows and agents" }).click();
  const agent = page.locator("[data-agent]").first();
  await agent.getByText("Acts for whoever asks it").waitFor();
  await agent.getByRole("button", { name: "Give it its own…" }).click();
  check("an agent cannot be an administrator", (await agent.getByRole("radio", { name: /^Administrator/ }).count()) === 0);
  await agent.getByRole("radio", { name: /^Developer/ }).check();
  await page.screenshot({ path: `${here}/profiles-agent.png`, fullPage: true });
  await agent.getByRole("button", { name: "Save" }).click();
  await agent.getByText("whoever asks it", { exact: true }).waitFor();
  await ask("Give it a new name");
  await question.getByRole("button", { name: "Yes", exact: true }).click();
  const own = await answer("Give it a new name");
  check("an agent with permissions of its own can do more than the one who asks", /Done\./.test(own), own);
  await agent.getByRole("button", { name: "Act for whoever asks" }).click();
  await agent.getByText("Acts for whoever asks it").waitFor();
  await ask("Change the tiles");
  const again = await answer("Change the tiles");
  check("until that is ended", /Whoever asks you may not change what is in Hallway/.test(again), again);
  await context.close();
});
