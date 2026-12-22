// An agent makes a dashboard, with Pi and a pretended model: a person sees what is on it, says yes, and
// turns the lamp on with it. Then the agent wants to change it, and the person says no.
import { createServer } from "node:http";
import { here } from "./place.mjs";

const asked = [];
const textOf = (content) => (typeof content === "string" ? content : (content ?? []).map(({ text = "" }) => text).join(""));
const jsonIn = (text) => JSON.parse(text.slice(text.search(/[[{]/)));
/** What the model does after each result, by what the person has written. */
const SCRIPTS = {
  make: [
    () => ["mixion_find", { words: "garden" }],
    ([found]) => [
      "dashboard_change",
      { name: "Garden", tiles: { lamp: { object: jsonIn(found)[0].object, size: [6, 3] }, night: { button: "Good night" } } },
    ],
  ],
  change: [
    () => ["dashboard_read", {}],
    ([list]) => ["dashboard_read", { dashboard: jsonIn(list)[0].dashboard }],
    ([, read]) => ["dashboard_change", { dashboard: jsonIn(read).dashboard, tiles: { lamp: null } }],
  ],
};

createServer(async (request, response) => {
  if (request.url === "/v1/models") {
    response.writeHead(200, { "content-type": "application/json" });
    return response.end(JSON.stringify({ data: [{ id: "tester", name: "Tester", context_length: 60000 }] }));
  }
  if (request.url !== "/v1/chat/completions") return response.writeHead(404).end();
  let body = "";
  for await (const chunk of request) body += chunk;
  const { messages, tools = [] } = JSON.parse(body);
  asked.push({ messages, tools: tools.map(({ function: { name } }) => name) });
  const at = messages.findLastIndex(({ role }) => role === "user");
  const script = /without the lamp/.test(textOf(messages[at].content)) ? SCRIPTS.change : SCRIPTS.make;
  const results = messages.slice(at + 1).filter(({ role }) => role === "tool").map(({ content }) => textOf(content));
  const send = (delta, finish_reason = null) =>
    response.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "tester", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  const step = script[results.length];
  if (step) {
    const [name, args] = step(results);
    send({ tool_calls: [{ index: 0, id: `call_${asked.length}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
    send({}, "tool_calls");
  } else {
    send({ content: `The tool said: ${results.at(-1)}` });
    send({}, "stop");
  }
  response.end("data: [DONE]\n\n");
}).listen(7497, "127.0.0.1");

process.env.MODEL_URL = "http://127.0.0.1:7497";
const stage = await import("./stage.mjs");
const check = (name, isTrue, detail = "") => {
  console.log(isTrue ? "ok    " : "WRONG ", name, detail);
  if (!isTrue) process.exitCode = 1;
};
const lampSays = () => stage.lamp.text.trim().split("\n").at(-1);

await stage.play(async () => {
  const { page } = stage;
  await page.getByLabel("Model").selectOption({ label: "Real: the first model it has" });
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByLabel("Message").fill("Help me make a dashboard for the garden");
  await page.keyboard.press("Enter");

  const request = page.locator(".request");
  await request.getByText('Make the dashboard "Garden"?').waitFor();
  check("it has the tools", asked[0].tools.includes("dashboard_change") && asked[0].tools.includes("dashboard_read"), asked[0].tools.join());
  const text = await request.innerText();
  check("the question tells what is on it", /New:\s+Garden lamp\s+Good night \(a button for flows\)/.test(text), text.replace(/\s+/g, " "));
  check("nobody can say always to a new one", !text.includes("Always"));
  await page.screenshot({ path: `${here}/makedashboard-request.png` });
  await request.getByRole("button", { name: "Yes" }).click();
  await page.getByText("The tool said: Done.").waitFor();
  const chat = page.url();

  await page.goto("http://localhost:7498/apps/dashboard/");
  await page.getByRole("link", { name: "Garden" }).click();
  const tiles = page.locator(".tile");
  await tiles.nth(1).waitFor();
  check("the dashboard has its tiles", (await tiles.count()) === 2);
  check("nothing has been turned on yet", !/^On\b/.test(lampSays()), lampSays());
  await tiles.first().getByRole("switch").or(tiles.first().getByRole("checkbox")).first().click();
  for (const end = Date.now() + 8000; !/^On\b/.test(lampSays()) && Date.now() < end; ) await stage.sleep(50);
  check("its switch turns the lamp on", /^On\b/.test(lampSays()), lampSays());
  await page.screenshot({ path: `${here}/makedashboard-page.png` });

  await page.goto(chat);
  await page.getByLabel("Message").fill("Make it without the lamp");
  await page.keyboard.press("Enter");
  await request.getByText('Change the dashboard "Garden"?').waitFor();
  const change = await request.innerText();
  check("the question tells what goes away", /Removed:\s+Garden lamp/.test(change) && change.includes("Always in this conversation"), change.replace(/\s+/g, " "));
  await request.getByRole("button", { name: "No", exact: true }).click();
  await page.getByText("The tool said: A person said no").waitFor();
  await page.goto("http://localhost:7498/apps/dashboard/");
  await page.getByRole("link", { name: "Garden" }).click();
  await tiles.nth(1).waitFor();
  check("after a no it is as it was", (await tiles.count()) === 2);
});
