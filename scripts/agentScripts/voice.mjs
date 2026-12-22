// Talks with MiXion in the browser: the app Audio, Chat, and the flow in examples/flows. The models
// for speech are real, and the person is a computer voice of Windows. The language model is
// pretended, unless MODEL_URL tells where a real one is.
//
//   SPEECH_MODELS   a folder where the plugin "Speech on the processor" has put its models. Without
//                   it they are installed, which takes minutes
//   OMNIVOICE       a Python that has OmniVoice. Without it, that plugin is not used
//   KYUTAI          a folder where the plugin "Pocket by Kyutai" has put its files, without a token.
//                   Without it, that plugin is not used
//   VOICE_SAMPLE    a WAV file with 3 to 12 seconds of somebody who speaks whole sentences. Without
//                   it, the part "voices" does nothing
import { execFileSync, execSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { divide } from "./parts.mjs";
import { here, root } from "./place.mjs";

const { SPEECH_MODELS = "", OMNIVOICE = "", KYUTAI = "", VOICE_SAMPLE = "", MODEL_URL = "" } = process.env;
const HOST = "http://localhost:7498";
const data = mkdtempSync(`${here}/data-`);
const errors = [];
let out = "";
let browser;
let page;
const part = divide(["audio", "voices", "chat", "flow"], (name) => page?.screenshot({ path: `${here}/failed-${name}.png` }));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const ok = (...parts) => console.log("ok  ", ...parts);
const check = (name, isTrue, detail = "") => {
  console.log(isTrue ? "ok  " : "WRONG", name, detail);
  if (!isTrue) process.exitCode = 1;
};
const picture = (name) => page.screenshot({ path: `${here}/voice-${name}.png` });

const mixion = spawn("bun", ["mixion", "start", "--port", "7498", "--hub-port", "7499", "--data", data], {
  cwd: root,
  env: { ...process.env, MIXION_KEYS: `${data}/keys` },
});
for (const stream of [mixion.stdout, mixion.stderr]) stream.on("data", (chunk) => (out += chunk));
const kill = () => {
  try {
    execSync(process.platform === "win32" ? `taskkill /PID ${mixion.pid} /T /F` : `kill ${mixion.pid}`, { stdio: "ignore" });
  } catch {}
};

// --- A pretend Seppia, which answers one word at a time ---

const asked = [];
/** How fast it writes, and how many answers were stopped before they were complete. */
let wordMs = 25;
let stopped = 0;
const ANSWER = "The capital of France is **Paris**. About two million people live there, and many more around it. Would you like to know more?";
createServer(async (request, reply) => {
  const json = (value) => reply.setHeader("content-type", "application/json").end(JSON.stringify(value));
  if (request.url === "/health") return json({ status: "ok", waiting: 0, running: false });
  if (request.url === "/v1/models") return json({ data: [{ id: "pretended", owned_by: "seppia", max_model_len: 32000, input_modalities: ["text"] }] });
  if (request.url === "/v1/stats") return json({ gpu: {}, last_request: null });
  let body = "";
  for await (const chunk of request) body += chunk;
  asked.push(JSON.parse(body || "{}").messages?.at(-1)?.content);
  const pause = wordMs;
  reply.on("close", () => void (stopped += Number(!reply.writableFinished)));
  for (const word of ANSWER.match(/\S+\s*/g)) {
    if (reply.destroyed) return;
    reply.write(`data: ${JSON.stringify({ choices: [{ delta: { content: word } }] })}\n\n`);
    await sleep(pause);
  }
  reply.end("data: [DONE]\n\n");
}).listen(7497, "127.0.0.1");

// --- A person ---

/** A file that Windows has spoken, with a little silence around it. */
function speech(name, text) {
  const path = join(data, `${name}.wav`);
  const script = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, 16, 1); $s.SetOutputToWaveFile('${path}', $f); $s.Speak('${text}'); $s.Dispose()`;
  execFileSync("powershell", ["-NoProfile", "-Command", script]);
  return path;
}
/** Takes the place of the microphone, and says what it is told to. */
function pretendMicrophone() {
  let context;
  let output;
  window.opened = 0;
  navigator.mediaDevices.getUserMedia = async () => {
    window.opened++;
    context = new AudioContext();
    output = context.createMediaStreamDestination();
    return output.stream;
  };
  window.say = async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
    const source = new AudioBufferSourceNode(context, { buffer: await context.decodeAudioData(bytes.buffer) });
    source.connect(output);
    source.start();
    await new Promise((done) => (source.onended = done));
  };
}
/** Holds the button, and lets go when everything has been said. */
async function talk(file) {
  const button = page.getByRole("button", { name: /Hold to talk|Wait|Speak now/ });
  await button.hover();
  await page.mouse.down();
  await page.getByText("Speak now").first().waitFor();
  const isSaid = page.evaluate((audio) => window.say(audio), readFileSync(file, "base64"));
  await sleep(500);
  await picture("talking");
  await isSaid;
  await page.mouse.up();
}

const approve = async (plugin, fields = {}) => {
  await page.goto(HOST);
  await page.getByRole("navigation", { name: "Apps" }).getByRole("link", { name: "Administration" }).click();
  const card = page.locator(`[data-plugin="${plugin}"]`);
  await card.getByRole("button", { name: /Approve/ }).click();
  // Settings that are not needed are folded, and are there when it has been approved.
  await card.getByRole("button", { name: "Turn off" }).waitFor();
  if (Object.keys(fields).length > 0) await card.locator("details").evaluateAll((all) => all.forEach((part) => (part.open = true)));
  for (const [label, value] of Object.entries(fields)) await card.getByLabel(new RegExp(`^${label}\\b`)).first().fill(value);
  if (Object.keys(fields).length > 0) await card.getByRole("button", { name: /^Save/ }).click();
  await card.getByText("running", { exact: true }).waitFor();
  ok(`${plugin} runs`);
};
const textOf = async (locator) => (await locator.innerText()).replace(/\s+/g, " ");

try {
  while (!out.includes("Open http")) await sleep(100);
  const question = speech("question", "What is the capital of France?");
  const wake = speech("wake", "Stop. Tell me about something else.");
  browser = await chromium.launch({
    channel: "msedge",
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${question}`],
  });
  const context = await browser.newContext({ viewport: { width: 1300, height: 900 }, colorScheme: "dark", acceptDownloads: true });
  const watched = (made) => {
    made.setDefaultTimeout(20_000);
    made.on("pageerror", (error) => errors.push(error.stack));
    made.on("dialog", (dialog) => dialog.accept());
    return made;
  };
  page = watched(await context.newPage());
  await page.goto(HOST);
  await page.getByLabel("Setup code").fill(/setup code: (\S+)/.exec(out)[1]);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("navigation", { name: "Apps" }).waitFor();

  await approve("seppia", { Model: "x.gguf", Port: new URL(MODEL_URL || "http://127.0.0.1:7497").port });
  await approve("sherpa", SPEECH_MODELS ? { "Folder for the models": SPEECH_MODELS } : {});
  if (OMNIVOICE) await approve("omnivoice", { Python: OMNIVOICE });
  if (KYUTAI) {
    cpSync(KYUTAI, `${data}/plugins/kyutai`, { recursive: true });
    await approve("kyutai");
  }

  // The models, which all parts need.

  await page.goto(`${HOST}/apps/audio/#models`);
  const model = (id) => page.locator(`[data-model="${id}"]`);
  await model("plugin-sherpa/parakeet").waitFor();
  await sleep(500);
  await picture("models");
  for (const id of ["plugin-sherpa/parakeet", "plugin-sherpa/pocket", "plugin-sherpa/dpdfnet"]) {
    const install = model(id).getByRole("button", { name: "Install" });
    if (!(await install.count())) continue;
    console.log(`     installs: ${await textOf(model(id).locator(".row").first())}`);
    await install.click();
    await sleep(3000);
    await picture("installing");
    await model(id).getByText(/Not running|Ready/).waitFor({ timeout: 900_000 });
    ok(`${id} is installed`);
  }
  ok("models:", (await page.locator("[data-model] header").allInnerTexts()).map((text) => text.replace(/\s+/g, " ")).join(" | "));

  // --- The app Audio ---
  await part("audio", async () => {
    // With the real microphone of the browser, which plays the file again and again.
    await page.getByRole("link", { name: "Try it" }).click();
    const button = page.getByRole("button", { name: "Hold to talk" });
    await button.hover();
    await page.mouse.down();
    await page.getByText("Speak now").first().waitFor();
    await sleep(2600);
    await page.mouse.up();
    await page.locator(".heard").waitFor({ timeout: 60_000 });
    ok("heard:", await textOf(page.locator(".heard")));
    await page.getByText(/began to speak after/).waitFor({ timeout: 60_000 });
    ok("times:", (await page.locator(".panel .dim").allInnerTexts()).join(" | "));
    await sleep(300);
    await picture("try");

    await page.goto(`${HOST}/#/home/settings`);
    await page.getByLabel("Use the microphone").check();
    await page.getByRole("button", { name: "Test the speaker" }).click();
    await page.getByText("Playing.").waitFor();
    await picture("station");
  });

  // --- Voices ---
  await part("voices", async () => {
    if (!VOICE_SAMPLE) return ok("not tried, since there is no VOICE_SAMPLE");
    await page.goto(`${HOST}/apps/audio/`);
    await page.getByRole("link", { name: "Voices" }).click();
    await page.getByRole("link", { name: "New voice" }).click();
    await page.locator('input[type="file"]').setInputFiles(VOICE_SAMPLE);
    await page.waitForFunction(() => document.querySelector("textarea").value.length > 5, null, { timeout: 60_000 });
    ok("the sample says:", await page.locator("textarea").inputValue());
    check("noise is removed, unless that is turned down", (await page.getByLabel("Remove noise").inputValue()) === "100");
    const way = page.locator("label", { hasText: "RNNoise" }).locator("select");
    check("noise is removed by DPDFNet, and RNNoise can be chosen", (await way.locator("option").allInnerTexts()).join() === "DPDFNet,RNNoise");
    check("nothing is in the way of that", (await page.locator(".warn").filter({ hasText: "RNNoise" }).count()) === 0);
    await picture("new-voice-cleaned");
    await way.selectOption({ label: "RNNoise" });
    await way.selectOption({ label: "DPDFNet" });
    await page.getByLabel("Quieter pauses").fill("80");
    await sleep(500);
    // Only OmniVoice uses the text, and can do without it.
    await page.locator("textarea").fill("");
    await page.getByLabel("Name").fill("Reader");
    await page.getByLabel(/It is my own voice/).check();
    await picture("new-voice");
    await page.getByRole("button", { name: "Make the voice" }).click();
    await page.getByRole("heading", { name: "Reader" }).waitFor();
    const speakers = await page.locator("select").last().locator("option").allInnerTexts();
    for (const name of speakers.slice(1)) {
      await page.locator("select").last().selectOption({ label: name });
      if (/^Pocket \d/.test(name)) {
        await page.getByRole("button", { name: "Read aloud" }).click();
        await page.getByText(/without a token from Hugging Face/).first().waitFor();
        ok(`${name} tells that it cannot copy voices`);
        continue;
      }
      for (const time of ["first", "second"]) {
        await page.getByRole("button", { name: "Read aloud" }).click();
        await page.getByRole("button", { name: "Stop" }).waitFor({ timeout: 120_000 });
        await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached", timeout: 120_000 });
        ok(`${name}, the ${time} time:`, await textOf(page.getByText(/began after/)));
      }
    }
    await sleep(300);
    await page.screenshot({ path: `${here}/voice-voice.png`, fullPage: true });
    ok("problems:", (await page.locator(".problem").allInnerTexts()).join(" | ") || "none");
    await page.getByRole("link", { name: "Voices" }).click();
    ok("the usual voice:", await textOf(page.locator(".panel label:has(input:checked)")));
    // What is said in one go. The choice is kept, and each of them says the text.
    for (const way of ["all", "first", "sentences"]) {
      await page.getByLabel("Usually").selectOption(way);
      await page.reload();
      await page.waitForFunction((way) => [...document.querySelectorAll("select")].some(({ value }) => value === way), way);
      await page.getByRole("link", { name: "Reader" }).or(page.getByRole("link", { name: "Change" })).first().click();
      await page.getByRole("heading", { name: "Reader" }).waitFor();
      await page.getByRole("button", { name: "Read aloud" }).click();
      await page.getByRole("button", { name: "Stop" }).waitFor({ timeout: 120_000 });
      await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached", timeout: 120_000 });
      ok(`in one go, ${way}:`, await textOf(page.getByText(/began after/)));
      await page.getByRole("link", { name: "Voices" }).click();
    }
    await picture("voices");
  });

  // From here, the microphone is pretended.
  await context.addInitScript(pretendMicrophone);
  await page.close();
  page = watched(await context.newPage());

  // --- Chat ---
  await part("chat", async () => {
    await page.goto(`${HOST}/apps/chat/`);
    await page.getByLabel("Name").first().fill("House");
    await page.getByRole("button", { name: "Create" }).click();
    await page.getByRole("link", { name: "New conversation" }).click();
    await picture("chat-new");
    wordMs = 300;
    await talk(question);
    await page.locator(".message.user").waitFor({ timeout: 30_000 });
    ok("Chat sent:", await textOf(page.locator(".message.user")));
    const silent = page.getByRole("button", { name: "Be silent" });
    await silent.waitFor({ timeout: 60_000 });
    await sleep(1500);
    await picture("chat");
    ok("Chat reads the answer:", await textOf(page.locator(".message.assistant").last()));
    wordMs = 25;
    await talk(wake);
    check("the answer stops too", stopped === 1, await textOf(page.locator(".message.assistant").first()));
    await page.locator(".message.user").nth(1).waitFor({ timeout: 30_000 });
    ok("interrupted with:", await textOf(page.locator(".message.user").nth(1)));
    await silent.waitFor({ timeout: 60_000 });
    await silent.click();
    await silent.waitFor({ state: "detached" });
    ok("it is silent");
    await page.getByLabel("Message").fill("And this is typed");
    await page.keyboard.press("Enter");
    await page.locator(".message.assistant").nth(2).waitFor();
    await sleep(2500);
    check("a typed question is not read aloud", (await silent.count()) === 0);
    // Until somebody turns it on, beside "Hold to talk".
    const aloud = page.getByRole("button", { name: "Read answers aloud" });
    const type = async (text, count) => {
      await page.getByLabel("Message").fill(text);
      await page.keyboard.press("Enter");
      await page.locator(".message.assistant").nth(count).waitFor();
    };
    await aloud.click();
    await page.waitForFunction(() => document.querySelector('[aria-label="Read answers aloud"]').ariaPressed === "true");
    await type("Typed, and read aloud", 3);
    await silent.waitFor({ timeout: 60_000 });
    check("then it is read aloud", true);
    await picture("chat-aloud");
    await aloud.click();
    await silent.waitFor({ state: "detached" });
    check("turning it off makes it silent at once", true);
    await type("Typed, and only written", 4);
    await sleep(2500);
    check("and the next one is only written", (await silent.count()) === 0);
    const heard = page.waitForFunction(() => [...document.querySelectorAll("button")].some((button) => button.textContent.includes("Be silent")), null, { timeout: 60_000 });
    await page.getByRole("button", { name: "Read this answer aloud" }).first().click();
    await heard;
    check("one answer can be read aloud", true);
    await silent.waitFor({ state: "detached", timeout: 60_000 });
    ok("problems:", (await page.locator(".problem").allInnerTexts()).join(" | ") || "none");
    ok("the microphone was turned on", await page.evaluate(() => window.opened), "times");
  });

  // --- The flow from examples ---
  await part("flow", async () => {
    const station = page;
    await station.goto(`${HOST}/#/home/settings`);
    await station.getByLabel("Use the microphone").check();
    await station.getByLabel("The button talks with").selectOption("");
    await station.getByText("Flows know it as").waitFor();
    page = watched(await context.newPage());
    await page.goto(`${HOST}/apps/flow/`);
    await page.locator('input[type="file"]').setInputFiles(join(root, "examples/flows/talk-with-an-agent.json"));
    const choice = page.getByLabel("Instead of A browser with its audio turned on");
    await choice.selectOption({ index: 1 });
    await picture("import");
    await page.getByRole("button", { name: "Import", exact: true }).last().click();
    await page.locator("section.node").first().waitFor();
    await sleep(500);
    await page.getByRole("button", { name: "Show all" }).click();
    await page.locator('[data-node="agent"] header').click();
    await page.getByLabel("Selected").getByLabel(/languageModel, provider/).selectOption({ index: 1 });
    await sleep(300);
    await page.getByRole("button", { name: "Deploy" }).click();
    await sleep(2500);
    await picture("flow");
    ok("flow problems:", (await page.locator(".problem").allInnerTexts()).join(" | ") || "none");
    const flow = page;
    page = station;
    await page.bringToFront();
    ok("the station:", await textOf(page.getByText("Flows know it as")));
    await talk(question);
    const released = Date.now();
    await page.getByText("Playing.").waitFor({ timeout: 60_000 });
    ok("the flow answers with audio", Date.now() - released, "ms after the button was released");
    await picture("flow-station");
    await sleep(1000); // A fast voice begins before all of this answer has been written.
    const before = stopped;
    wordMs = 300;
    await talk(question);
    await sleep(2500);
    await talk(wake);
    check("in the flow, the answer stops too", stopped === before + 1, `${stopped - before} stopped`);
    await sleep(2500);
    check("and the next question is asked at once", /something else/.test(asked.at(-1)), asked.at(-1));
    await sleep(1000);
    page = flow;
    await page.bringToFront();
    await picture("flow-running");
  });

  console.log("     the model was asked:", JSON.stringify(asked));
  ok("MiXion warned about:", out.split("\n").filter((line) => /warn|fail|error/i.test(line)).join("\n") || "nothing");
} catch (error) {
  process.exitCode = 1;
  console.log("FAILED", error.message, "\n", out.slice(-1500));
  await page?.screenshot({ path: `${here}/failed.png` });
} finally {
  console.log("page errors:", errors);
  await browser?.close();
  kill();
  await sleep(1000);
  rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  process.exit();
}
