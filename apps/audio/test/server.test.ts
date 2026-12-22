// The nodes and the voices, with models that only pretend: packages/speech/test/fake.ts says one
// sample for each letter, and writes the samples that it hears as numbers.

import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Broker, type AudioFrame } from "@mixion/core";
import { createHub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { type ModelOptions, serveModel, writeWav } from "@mixion/speech";
import { transcribe } from "@mixion/ui/transcribe";
import { leaveWithParent } from "../server/parent";
import { startServer } from "../server/server";

const FAKE = join(import.meta.dir, "../../../packages/speech/test/fake.ts");
const cleanUps: (() => unknown)[] = [];
afterEach(async () => {
  for (const action of cleanUps.splice(0).reverse()) await action();
});

async function until(isTrue: () => unknown, withinMs = 5000): Promise<void> {
  for (const end = Date.now() + withinMs; !isTrue(); ) {
    if (Date.now() > end) throw new Error(`It did not happen: ${isTrue}`);
    await Bun.sleep(5);
  }
}

const NAMES = { "SpeechToTextModel@1": "Ear", "TextToSpeechModel@1": "Mouth", "NoiseSuppressionModel@1": "Broom" };
async function setUp(models: (keyof typeof NAMES)[], options: Partial<ModelOptions> = {}) {
  const broker = new Broker({ onWarning: () => {} });
  const warnings: string[] = [];
  const connect = (uid: string) => {
    const hub = createHub({ broker, uid, onWarning: (text) => warnings.push(text) });
    cleanUps.push(() => hub.close());
    return hub;
  };
  const data = mkdtempSync(join(tmpdir(), "mixion-audio-"));
  cleanUps.push(() => rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  for (const type of models) {
    const model = await serveModel(connect(NAMES[type].toLowerCase()), {
      type,
      key: "model",
      name: NAMES[type],
      runsOn: "processor",
      priority: 50,
      command: () => [process.execPath, FAKE],
      data: join(data, NAMES[type]),
      settings: { speed: { type: "number" } },
      install: { needs: "", isThere: () => true, run: async () => {} },
      log: () => {},
      ...options,
    });
    cleanUps.push(() => model.stop());
  }
  const audio = connect("plugin-audio");
  const server = await startServer(audio, join(data, "audio"));
  cleanUps.push(() => server.stop());
  const user = connect("user");
  const station = await user.share("AudioStation@1", { key: "station" });
  return { data, user, audio, station, connect, warnings, broker };
}

const frameOf = (...samples: number[]): AudioFrame => ({ sampleRate: 8000, channels: 1, samples: Int16Array.from(samples) });
const SECOND = Array.from({ length: 8000 }, () => 100);

/** Receives what is said as a list of texts, each from a start to its end. */
function listenTo(port: { listen(listener: (frame: AudioFrame, info: { start: boolean; end: boolean }) => void): () => void }) {
  const said: string[] = [];
  const times: number[] = [];
  let isOpen = false;
  const stop = port.listen(({ samples }, { start, end }) => {
    if (start) {
      said.push("");
      isOpen = true;
    }
    expect(isOpen).toBe(true);
    times.push(performance.now());
    said[said.length - 1] += String.fromCodePoint(...samples.filter((sample) => sample !== 0));
    if (end) isOpen = false;
  });
  cleanUps.push(stop);
  return { said, times, isOver: () => said.length > 0 && !isOpen };
}

test("what is said while the button is held becomes a text", async () => {
  const { user, station } = await setUp(["SpeechToTextModel@1"]);
  const node = await user.create("SpeechToText@1");
  await user.link(station.outs.audio, node.ins.audio);
  await until(() => station.outs.audio.isActive);
  const events: string[] = [];
  node.events.speechStarted.subscribe(() => events.push("speechStarted"));
  node.events.transcribed.subscribe(({ text }) => events.push(`transcribed ${text.length}`));
  const { audio } = station.outs;
  await Bun.sleep(20);

  audio.write(frameOf(1, 2), {}); // Before the button, it is not a part of anything.
  audio.write(frameOf(...SECOND.slice(0, 4000)), { start: true });
  await waitFor(node.outs.status, "listening");
  audio.write(frameOf(...SECOND.slice(0, 100)), { end: true });
  await until(() => events.length === 2);
  expect(events).toEqual(["speechStarted", `transcribed ${"8000".length + 4100 * " 100".length}`]);
  await waitFor(node.outs.status, "idle");
  expect(await node.outs.usedModel.get()).toBe("Ear");
  expect(await node.outs.delay.get()).toBeGreaterThan(0);

  // A short touch only interrupts.
  audio.write(frameOf(100), { start: true, end: true });
  await until(() => events.length === 3);
  audio.write(frameOf(...SECOND.map(() => 3)), { start: true, end: true });
  await waitFor(node.outs.error, "The microphone gives no audio. It may be turned off");
  expect(events.slice(2)).toEqual(["speechStarted", "speechStarted"]);

  await node.remove();
  await until(() => !station.outs.audio.isActive);
});

test("speech ends by itself when the microphone disappears", async () => {
  const { user, station } = await setUp(["SpeechToTextModel@1"]);
  const node = await user.create("SpeechToText@1");
  const link = await user.link(station.outs.audio, node.ins.audio);
  await until(() => station.outs.audio.isActive);
  station.outs.audio.write(frameOf(...SECOND), { start: true });
  await waitFor(node.outs.status, "listening");
  await link.remove();
  await waitFor(node.outs.status, "idle", { withinMs: 5000 });
  expect((await node.outs.text.get())!.startsWith("8000 100")).toBe(true);
});

test("text is read aloud while it is written, only if somebody listens", async () => {
  const { user } = await setUp(["TextToSpeechModel@1"]);
  const writer = await user.share(
    await user.defineType({ name: "test.Writer", version: 1, outs: { text: "text" } }),
    { key: "writer" },
  );
  const node = await user.create("TextToSpeech@1");
  await user.link(writer.outs.text, node.ins.text);
  await expect(node.calls.say({ text: "Hello" })).rejects.toThrow("Nobody receives the audio");
  expect(writer.outs.text.isActive).toBe(false);

  const { said, isOver } = listenTo(node.outs.audio);
  await until(() => writer.outs.text.isActive);
  writer.outs.text.write("The **lamp** is", { start: true });
  writer.outs.text.write(" on. It is");
  await until(() => said[0] === "The lamp is on.");
  expect(isOver()).toBe(false);
  writer.outs.text.write(" late", { end: true });
  await until(isOver);
  expect(said).toEqual(["The lamp is on.It is late"]);
  expect(await node.outs.usedModel.get()).toBe("Mouth");
  await node.calls.say({ text: "One." });
  await node.calls.say({ text: "Two." });
  await until(() => said.length === 3 && isOver());
  expect(said.slice(1)).toEqual(["One.", "Two."]);
  await waitFor(node.outs.status, "idle");
});

test("it is sent only a little before it is heard, and can be interrupted", async () => {
  const { user } = await setUp(["TextToSpeechModel@1"]);
  const writer = await user.share(await user.defineType({ name: "test.Writer", version: 1, outs: { text: "text" } }), { key: "writer" });
  const node = await user.create("TextToSpeech@1");
  await user.link(writer.outs.text, node.ins.text);
  const { said, times, isOver } = listenTo(node.outs.audio);
  await until(() => writer.outs.text.isActive);
  // Each sentence is followed by 120 ms of silence.
  writer.outs.text.write("A. ".replace("A", "Aa").repeat(12), { start: true });
  await until(() => times.length >= 9);
  await Bun.sleep(100);
  const count = said[0]!.length;
  expect(count).toBeLessThan(12 * 3);
  await node.calls.stop();
  await until(isOver);
  writer.outs.text.write("Not this. Nor this. ");
  writer.outs.text.write("", { end: true });
  await Bun.sleep(300);
  expect(said).toHaveLength(1);
  expect(said[0]!.length).toBeLessThanOrEqual(count + 3);
  writer.outs.text.write("But this.", { start: true, end: true });
  await until(() => said.length === 2 && isOver());
  expect(said[1]).toBe("But this.");
});

test("it can be chosen what is said in one go", async () => {
  const { user } = await setUp(["TextToSpeechModel@1"]);
  const writer = await user.share(await user.defineType({ name: "test.Writer", version: 1, outs: { text: "text" } }), { key: "writer" });
  const node = await user.create("TextToSpeech@1");
  await user.link(writer.outs.text, node.ins.text);
  const { said, isOver } = listenTo(node.outs.audio);
  await until(() => writer.outs.text.isActive);
  const isSaid = (count: number) => until(() => said.length === count && isOver());
  // A space is only there between sentences that are said together.
  await node.calls.say({ text: "One. Two. Three." });
  await isSaid(1);
  expect(said[0]).toBe("One.Two.Three.");

  // The usual choice is used, until the node has its own.
  const usual = user.object("plugin-audio/voices", "Voices@1").ins.divide;
  await usual.set("first");
  await node.calls.say({ text: "One. Two. Three." });
  await isSaid(2);
  expect(said[1]).toBe("One.Two. Three.");
  // If the rest is not complete when the first is nearly over, what there is of it is said.
  writer.outs.text.write("One. Two. Three. Fo", { start: true });
  await until(() => said[2] === "One.Two. Three.");
  writer.outs.text.write("ur.", { end: true });
  await isSaid(3);
  expect(said[2]).toBe("One.Two. Three.Four.");

  await node.ins.divide.set("all");
  writer.outs.text.write("One. Two. ", { start: true });
  await Bun.sleep(200);
  expect(said).toHaveLength(3);
  writer.outs.text.write("Three", { end: true });
  await isSaid(4);
  expect(said[3]).toBe("One. Two. Three");
  // A text that never ends is said when nothing more comes.
  writer.outs.text.write("One. Two", { start: true });
  await until(() => said[4] === "One. Two");
  // Somebody interrupts while it waits.
  writer.outs.text.write(" More. ");
  await node.calls.stop();
  await until(isOver);
  await node.calls.say({ text: "Last. One." });
  await isSaid(6);
  expect(said[5]).toBe("Last. One.");
});

test("another model goes on when one fails", async () => {
  const { user, connect, data } = await setUp(["TextToSpeechModel@1"]);
  const other = await serveModel(connect("better"), {
    type: "TextToSpeechModel@1",
    key: "model",
    name: "Better",
    runsOn: "graphics",
    priority: 90,
    command: () => [process.execPath, FAKE, "broken"],
    data: join(data, "better"),
    install: { needs: "", isThere: () => true, run: async () => {} },
    log: () => {},
  });
  cleanUps.push(() => other.stop());
  const node = await user.create("TextToSpeech@1");
  const { said, isOver } = listenTo(node.outs.audio);
  await Bun.sleep(50);
  await node.calls.say({ text: "Hello." });
  await until(isOver);
  expect(said).toEqual(["Hello."]);
  expect(await node.outs.usedModel.get()).toBe("Mouth");
  // It cannot be said by any of them, and the rest is not lost for that.
  await node.calls.say({ text: "fail" });
  await waitFor(node.outs.error, "Mouth: It cannot say this");
  await node.calls.say({ text: "Again." });
  await until(() => said.length === 2 && isOver());
  expect(said[1]).toBe("Again.");
  await waitFor(node.outs.error, "");
});

const sampleOf = (seconds: number) =>
  Buffer.from(writeWav({ sampleRate: 8000, channels: 2, samples: new Int16Array(16_000 * seconds).fill(5) })).toString("base64");

test("voices are made, changed, learned by the models, and kept", async () => {
  const { user, data, audio } = await setUp(["TextToSpeechModel@1"]);
  const maker = user.object("plugin-audio/voices", "Voices@1");
  const create = (name: string, text: string, wav: string) => maker.calls.create({ name, text, wav }).then(({ object }) => object);
  for (const [name, text, wav, problem] of [
    ["", "Hello.", sampleOf(3), "needs a name"],
    ["Ann", "Hello.", sampleOf(1), "2 to 15 seconds, and this has 1.0"],
    ["Ann", "Hello.", sampleOf(16), "2 to 15 seconds"],
    ["Ann", "Hello.", "bm8=", "not a WAV file"],
  ] as const) {
    await expect(create(name, text, wav)).rejects.toThrow(problem);
  }
  expect(readdirSync(join(data, "audio/voices"))).toEqual([]);

  const node = await user.create("TextToSpeech@1");
  const { said, isOver } = listenTo(node.outs.audio);
  await Bun.sleep(50);
  await node.calls.say({ text: "Start." }); // So that the model is ready.
  await until(isOver);

  const ann = user.object(await create("Ann Åse", "Hello.", sampleOf(3)), "Voice@1");
  expect(ann.id).toMatch(/^plugin-audio\/voice\.ann-se-\w{6}$/);
  await waitFor(maker.ins.voice, ann.id); // The first becomes the usual one.
  expect(await ann.outs.seconds.get()).toBe(3);
  const samples = join(data, "Mouth/samples");
  await until(() => readdirSync(samples).some((file) => file.endsWith(".kept")));
  await node.calls.say({ text: "Hi. " });
  await until(() => said.length === 2 && isOver());
  expect(said[1]).toBe('Hi.Hello.|{}|kept');

  await ann.calls.save({ text: "Good evening.", settings: { "mouth/model": { speed: 2 } } });
  expect(await ann.outs.text.get()).toBe("Good evening.");
  await until(() => readdirSync(samples).filter((file) => file.endsWith(".kept")).length === 2);
  await ann.calls.rename({ name: "Bea" });
  const bob = await create("Bob", "I am Bob.", sampleOf(2));
  await node.ins.voice.set(bob);
  await node.calls.say({ text: "Hi. " });
  await until(() => said.length === 3 && isOver());
  expect(said[2]).toContain("I am Bob.");
  expect((await user.object(bob, "Voice@1").calls.listen()).wav.length).toBeGreaterThan(40_000);

  // Another start of the program finds them again.
  audio.close();
  const again = createHub();
  cleanUps.push(() => again.close());
  const server = await startServer(again, join(data, "audio"));
  cleanUps.push(() => server.stop());
  const found = again.object(`${again.uid}/${ann.id.split("/")[1]}`, "Voice@1");
  expect(await found.outs.text.get()).toBe("Good evening.");
  expect(await found.outs.settings.get()).toEqual({ "mouth/model": { speed: 2 } });
  await found.calls.remove();
  expect(readdirSync(join(data, "audio/trash"))).toHaveLength(1);
  expect(existsSync(join(data, "audio/trash", readdirSync(join(data, "audio/trash"))[0]!, "sample.wav"))).toBe(true);
  await until(() => readdirSync(join(data, "audio/voices")).length === 1);
});

test("a voice can be without its text, which only OmniVoice uses", async () => {
  const { user } = await setUp([]);
  const { object } = await user.object("plugin-audio/voices", "Voices@1").calls.create({ name: "Ann", text: "  ", wav: sampleOf(3) });
  const voice = user.object(object, "Voice@1");
  expect(await voice.outs.text.get()).toBe("");
  await voice.calls.save({ text: "", settings: {} });
});

test("without a model, the nodes say what to do", async () => {
  const { user, station } = await setUp([]);
  const ear = await user.create("SpeechToText@1");
  await user.link(station.outs.audio, ear.ins.audio);
  await until(() => station.outs.audio.isActive);
  station.outs.audio.write(frameOf(...SECOND), { start: true, end: true });
  await waitFor(ear.outs.error, "No model can turn speech into text. A plugin for it must be approved in Administration");
  const mouth = await user.create("TextToSpeech@1");
  listenTo(mouth.outs.audio);
  await Bun.sleep(50);
  await mouth.calls.say({ text: "Hello" });
  await waitFor(mouth.outs.error, "No model can turn text into speech. A plugin for it must be approved in Administration");
});

test("the nodes that a page made for itself are removed when the page is gone", async () => {
  const { user, audio, connect } = await setUp([]);
  const page = connect("page");
  const line = await page.share("AudioStation@1", { key: "line", internal: true });
  const ear = await audio.share("SpeechToText@1", { key: "ear", parent: line.id, internal: true });
  await page.link(line.outs.audio, ear.ins.audio);
  leaveWithParent(audio, ear, 100);
  const known = user.discover("SpeechToText@1", { internal: true });
  await until(() => known.objects.length === 1);

  await Bun.sleep(150);
  expect(known.objects.length).toBe(1);
  await page.close();
  await until(() => known.objects.length === 0);
});

test("the nodes of a page are removed at once when its station is", async () => {
  const { user, connect } = await setUp([]);
  const page = connect("page");
  const line = await page.share("AudioStation@1", { key: "line", internal: true });
  await page.create("SpeechToText@1", { parent: line.id, internal: true });
  const ofFlow = await page.create("SpeechToText@1", { key: "other" });
  const known = user.discover("SpeechToText@1", { internal: true });
  await until(() => known.objects.length === 2);

  await line.remove();
  await until(() => known.objects.length === 1);
  expect(known.objects[0]!.id).toBe(ofFlow.id);
});

test("what is said in a recording can be written", async () => {
  const { user } = await setUp(["SpeechToTextModel@1"]);
  // It is sent in several frames.
  const samples = new Int16Array(8000 * 2).fill(1000);
  const text = await transcribe(user, { sampleRate: 8000, channels: 1, samples });
  expect(text.split(" ").length).toBe(1 + samples.length);
  expect(user.discover("SpeechToText@1", { internal: true }).objects).toEqual([]);
});

test("a node is removed if its page was closed while this program was away", async () => {
  const { user, audio } = await setUp([]);
  const ear = await audio.share("SpeechToText@1", { key: "ear", parent: "page/line", internal: true });
  leaveWithParent(audio, ear, 50);
  const known = user.discover("SpeechToText@1", { internal: true });
  await until(() => known.objects.length === 1);
  await until(() => known.objects.length === 0);
});

test("a recording is cleaned by a model, and it is told why if there is none", async () => {
  const seconds = (count: number) => Buffer.from(writeWav(frameOf(...Array.from({ length: count }, () => SECOND).flat()))).toString("base64");
  const { user } = await setUp(["NoiseSuppressionModel@1"]);
  const { clean } = user.object("plugin-audio/voices", "Voices@1").calls;
  const { wav, by } = await clean({ wav: seconds(1) });
  expect(by).toBe("Broom");
  expect(Buffer.from(wav, "base64")).toEqual(Buffer.from(writeWav(frameOf(...SECOND.map(() => 50)))));
  await expect(clean({ wav: seconds(11) })).rejects.toThrow("longer than 10 seconds");

  const other = await setUp([]);
  const answer = other.user.object("plugin-audio/voices", "Voices@1").calls.clean({ wav: seconds(1) });
  await expect(answer).rejects.toThrow("No model can remove noise");
});
