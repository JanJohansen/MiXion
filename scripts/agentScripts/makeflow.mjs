// An agent makes a flow and a function, with Pi and a pretended model: a person tries the function and
// saves it, sees what is new in the flow, and says yes. Then the lamp is turned on.
import { createServer } from "node:http";
import { here } from "./place.mjs";

const asked = [];
const textOf = (content) => (typeof content === "string" ? content : (content ?? []).map(({ text = "" }) => text).join(""));
/** What the model does after each result. It takes the ids from what the tools have told. */
const STEPS = [
  () => ["flow_nodes", { words: "garden lamp" }],
  () => [
    "flow_code",
    {
      kind: "function", name: "Opposite", description: "On when the other is off",
      ins: { input: { type: "boolean", description: "What to turn around" } }, outs: { output: "boolean" },
      code: "return { output: !ins.input };",
    },
  ],
  ([found, code]) => [
    "flow_draft",
    {
      name: "Garden light",
      nodes: {
        off: { create: "logic.Constant@1", ins: { value: false } },
        opposite: { create: /"create": "(\S+)"/.exec(code)[1] },
        lamp: { object: JSON.parse(found).devices[0].object },
      },
      links: [{ from: "off.value", to: "opposite.input" }, { from: "opposite.output", to: "lamp.on" }],
    },
  ],
  (results) => ["flow_deploy", { flow: JSON.parse(results[2]).flow }],
];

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
  const results = messages.slice(at + 1).filter(({ role }) => role === "tool").map(({ content }) => textOf(content));
  const send = (delta, finish_reason = null) =>
    response.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "tester", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  const step = STEPS[results.length];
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

await stage.play(async () => {
  const { page } = stage;
  await page.getByLabel("Model").selectOption({ label: "Real: the first model it has" });
  await page.getByRole("group", { name: "What it may do" }).getByRole("combobox").nth(1).selectOption("draft");
  await page.screenshot({ path: `${here}/makeflow-agent.png`, fullPage: true });
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByLabel("Message").fill("Help me make a flow that turns the garden lamp on");
  await page.keyboard.press("Enter");

  const request = page.locator(".request");
  await request.getByText("Save the new function Opposite?").waitFor();
  const system = textOf(asked[0].messages[0].content);
  check("the model is told how to make flows", system.includes("flow_draft") && system.includes("make-a-flow"));
  check("it has the tools", asked[0].tools.includes("flow_deploy"), asked[0].tools.join());
  await request.getByRole("button", { name: "Try" }).click();
  await request.getByText("output = true").waitFor();
  check("the function was tried", true);
  await page.screenshot({ path: `${here}/makeflow-code.png` });
  await request.getByRole("button", { name: "Save it" }).click();

  await request.getByText('Deploy the new flow "Garden light"?').waitFor();
  const text = await request.innerText();
  check("the question tells what is new", /It can change: Garden/.test(text) && /Opposite: output → Garden/.test(text), text.replace(/\s+/g, " "));
  check("nobody can say always", !text.includes("Always"));
  check("nothing has happened yet", !/^On\b/.test(stage.lamp.text.trim().split("\n").at(-1)), stage.lamp.text.trim().split("\n").at(-1));
  await page.screenshot({ path: `${here}/makeflow-deploy.png` });
  await request.getByRole("button", { name: "Yes" }).click();
  await page.getByText("The tool said: Done. The flow runs now.").waitFor();
  check("the lamp is on", /^On\b/.test(stage.lamp.text.trim().split("\n").at(-1)), stage.lamp.text.trim().split("\n").at(-1));

  await page.goto("http://localhost:7498/apps/flow/");
  await page.getByRole("link", { name: "Garden light" }).or(page.getByRole("button", { name: "Garden light" })).first().click();
  await page.getByText("Running", { exact: true }).waitFor();
  await page.locator("section.node").nth(2).waitFor();
  check("the flow has its nodes", (await page.locator("section.node").count()) === 3);
  await page.screenshot({ path: `${here}/makeflow-flow.png` });

  await page.getByRole("link", { name: "Help me change this flow" }).click();
  const message = page.getByLabel("Message");
  await message.waitFor();
  await page.waitForFunction(() => document.querySelector("textarea")?.value.includes("Garden light"));
  const begun = await message.inputValue();
  check("Chat has begun the message", /^Help me change the flow "Garden light" \([\w-]+\/[\w-]+\): $/.test(begun), begun);
  check("nothing has been sent", (await page.locator(".request").count()) === 0 && page.url().includes("/apps/chat/#/flow/"), page.url());
  check("the agent may change flows", (await page.getByText("may not change flows").count()) === 0);
});
