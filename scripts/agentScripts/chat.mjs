// Pictures and the level of thinking in Chat, with Pi and with Basic. The model is pretended, and tells
// what it got. Reading aloud is tried in voice.mjs, with real audio models.
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { here } from "./place.mjs";

const asked = [];
const MODELS = [
  { id: "eyes", name: "Eyes", context_length: 60000, architecture: { input_modalities: ["text", "image"] }, reasoning: { supported_efforts: ["high", "low", "none"] } },
  { id: "blind", name: "Blind", context_length: 60000 },
];
createServer(async (request, response) => {
  if (request.url === "/v1/models") {
    response.writeHead(200, { "content-type": "application/json" });
    return response.end(JSON.stringify({ data: MODELS }));
  }
  if (request.url !== "/v1/chat/completions") return response.writeHead(404).end();
  let body = "";
  for await (const chunk of request) body += chunk;
  const { messages, model, reasoning_effort: effort = "none was told" } = JSON.parse(body);
  const parts = messages.filter(({ role }) => role === "user").flatMap(({ content }) => (typeof content === "string" ? [{ text: content }] : content));
  const pictures = parts.filter(({ type }) => type === "image_url").map(({ image_url: { url } }) => url);
  asked.push({ model, effort, pictures, bytes: body.length, text: parts.map(({ text = "" }) => text).join(" ") });
  const send = (delta, finish_reason = null) =>
    response.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
  send({ content: `I see ${pictures.length}. Effort: ${effort}. Question ${asked.length}.` });
  send({}, "stop");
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
  const picture = (name) => page.screenshot({ path: `${here}/chat-${name}.png` });
  const answered = (text) => page.locator(".message.assistant").filter({ hasText: text }).last().waitFor();
  const drafts = page.getByRole("list", { name: "Pictures to send" }).locator("li");
  const send = page.getByRole("button", { name: "Send" });
  /** A picture with noise, which is hard to make small. */
  const paste = (width, height, text = "") =>
    page.getByLabel("Message").evaluate(
      async (field, [width, height, text]) => {
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext("2d");
        const pixels = context.createImageData(width, height);
        for (let at = 0; at < pixels.data.length; at += 65536) crypto.getRandomValues(pixels.data.subarray(at, at + 65536));
        context.putImageData(pixels, 0, 0);
        const data = new DataTransfer();
        data.items.add(new File([await canvas.convertToBlob({ type: "image/png" })], "noise.png", { type: "image/png" }));
        if (text) data.setData("text/plain", text);
        field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      },
      [width, height, text],
    );

  // The agent, which Pi runs since it may use things.
  await page.getByLabel("Model").selectOption({ label: "Real: Eyes" });
  const levels = page.getByLabel("Thinking");
  check("the levels of the model can be chosen", (await levels.locator("option").allInnerTexts()).join() === "As usual,No thinking,Low,High");
  await levels.selectOption("low");
  await page.getByLabel("Read answers aloud").selectOption("always");
  await page.screenshot({ path: `${here}/chat-agent.png`, fullPage: true });
  await page.getByRole("button", { name: "Create" }).click();

  // A new session with two pictures, one chosen and one pasted.
  await page.getByLabel("How much it thinks").waitFor();
  check("the agent's level is shown", (await page.getByLabel("How much it thinks").innerText()).includes("As the agent: low"));
  const screen = await page.screenshot();
  await page.getByLabel("Pictures", { exact: true }).setInputFiles({ name: "screen.png", mimeType: "image/png", buffer: screen });
  await drafts.first().waitFor();
  await paste(3000, 2000);
  await drafts.nth(1).waitFor();
  await paste(100, 100, "copied from a document");
  await picture("new");
  check("a text that was copied with a picture stays a text", (await drafts.count()) === 2);
  await page.getByLabel("Pictures", { exact: true }).setInputFiles({ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
  await page.getByText("This browser cannot read broken.png").waitFor();
  await page.getByLabel("Message").fill("What are these?");
  await send.click();
  await answered("I see 2. Effort: low.");
  check("Pi sends both, as JPEG", asked[0].pictures.every((url) => url.startsWith("data:image/jpeg;base64,")), `${asked[0].bytes} bytes`);
  const sent = page.locator(".message.user .sent");
  await sent.nth(1).waitFor();
  check("the drafts are gone", (await drafts.count()) === 0);
  await sent.first().click();
  await picture("session");
  await sent.first().click();

  // Another level, and a picture without a text.
  await page.getByLabel("How much it thinks").selectOption("high");
  await paste(64, 64);
  await drafts.first().waitFor();
  await drafts.getByRole("button", { name: "Remove the picture" }).click();
  check("a picture can be removed, and then nothing can be sent", (await drafts.count()) === 0 && (await send.isDisabled()));
  await paste(64, 64);
  await drafts.first().waitFor();
  await send.click();
  await answered("I see 3. Effort: high.");

  // After a restart, the pictures and the level are still there.
  // MiXion is stopped hard, and an answer is only certain to be there when it is in the file of its session.
  const sessions = join(stage.data, "plugins/chat/sessions");
  const isSaved = () =>
    readdirSync(sessions, { recursive: true }).some((name) => name.endsWith(".jsonl") && readFileSync(join(sessions, name)).includes("Question 2."));
  for (let i = 0; i < 100 && !isSaved(); i++) await stage.sleep(100);
  check("the answer is in the file of the session", isSaved());
  await stage.restart();
  await sent.nth(2).waitFor();
  check("pictures are shown after a restart", (await sent.count()) === 3);
  check("the level too", (await page.getByLabel("How much it thinks").inputValue()) === "high");
  await page.getByLabel("Message").fill("And now?");
  await page.keyboard.press("Enter");
  await answered("I see 3. Effort: high. Question 3.");

  // Basic, which sends all of the session each time.
  await page.goto(`${stage.CHAT}#/agent`);
  await page.getByRole("heading", { name: "New agent" }).waitFor();
  await page.getByLabel("Name").fill("Simple");
  await page.getByLabel("Model").selectOption({ label: "Real: Eyes" });
  await page.getByLabel("Harness type").selectOption({ label: "Basic" });
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByLabel("How much it thinks").selectOption("off");
  await page.getByLabel("Pictures", { exact: true }).setInputFiles({ name: "screen.png", mimeType: "image/png", buffer: screen });
  await drafts.first().waitFor();
  await page.getByLabel("Message").fill("What is on it?");
  await page.keyboard.press("Enter");
  await answered("I see 1. Effort: none.");
  await page.getByLabel("Message").fill("Look again");
  await page.keyboard.press("Enter");
  await answered("I see 1. Effort: none. Question 5.");

  // On a phone, everything must be on the page.
  await page.setViewportSize({ width: 390, height: 780 });
  await stage.sleep(300);
  await picture("phone");
  check("the title has room on a phone", (await page.locator("article h1").boundingBox()).width > 200);
  check("nothing is outside of a phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1200, height: 1000 });

  // A model that cannot see.
  await page.goto(`${stage.CHAT}#/agent`);
  await page.getByRole("heading", { name: "New agent" }).waitFor();
  await page.getByLabel("Name").fill("Blind");
  await page.getByLabel("Model").selectOption({ label: "Real: Blind" });
  check("it has no levels", (await page.getByLabel("Thinking").count()) === 0);
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByLabel("Message").waitFor();
  await page.getByText("New session", { exact: true }).last().waitFor();
  await page.waitForFunction(() => !document.querySelector('input[type="file"]'));
  check("no button for pictures", (await page.getByRole("button", { name: "Add pictures" }).count()) === 0);
  await paste(64, 64);
  await page.getByText("The model of this agent cannot see pictures").waitFor();
  check("a pasted one is refused with a reason", true);
});
