// Models with a program that only pretends, see fake.ts.

import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Broker, type Gate, NOTHING } from "@mixion/core";
import { createHub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { ModelList, type ModelOptions, sampleId, serveModel, type VoiceChoice, writeWav } from "../src";

const cleanUps: (() => unknown)[] = [];
afterEach(async () => {
  for (const action of cleanUps.splice(0).reverse()) await action();
});

function setUp(gate?: Gate) {
  const broker = new Broker({ onWarning: () => {}, ...(gate && { gate }) });
  const connect = (uid: string) => {
    const hub = createHub({ broker, uid });
    cleanUps.push(() => hub.close());
    return hub;
  };
  const data = mkdtempSync(join(tmpdir(), "mixion-speech-"));
  cleanUps.push(() => rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const serve = async (key: string, options: Partial<ModelOptions> & { wish?: string } = {}) => {
    const { wish = "", ...rest } = options;
    const model = await serveModel(connect(`plugin-${key}`), {
      type: "TextToSpeechModel@1",
      key: "model",
      name: key,
      runsOn: "processor",
      priority: 50,
      command: () => [process.execPath, join(import.meta.dir, "fake.ts"), wish],
      data: join(data, key),
      settings: { speed: { type: "number", default: 1 } },
      install: { needs: "nothing", isThere: () => true, run: async () => {} },
      log: () => {},
      lookMs: 30,
      ...rest,
    });
    cleanUps.push(() => model.stop());
    return user.object(`plugin-${key}/model`, "TextToSpeechModel@1");
  };
  const user = connect("user");
  const list = (kind: ConstructorParameters<typeof ModelList>[1]) => {
    const models = new ModelList(user, kind);
    cleanUps.push(() => models.stop());
    return models;
  };
  return { data, user, connect, serve, list };
}

const wav = writeWav({ sampleRate: 8000, channels: 1, samples: Int16Array.from([1, 2, 3]) });
const voiceOf = (text: string, settings = {}): VoiceChoice => ({ id: sampleId(wav, text), text, wav: () => wav, settings });

async function textOf(sounds: AsyncIterable<{ sampleRate: number; samples: Int16Array }>): Promise<string> {
  let text = "";
  for await (const { sampleRate, samples } of sounds) {
    expect(sampleRate).toBe(8000);
    text += String.fromCodePoint(...samples);
  }
  return text;
}
const problemOf = (work: Promise<unknown>) => work.then(() => "nothing", (error: Error) => error.message);

test("a model starts when it is needed, speaks with a voice, and remembers what it has learned", async () => {
  const { serve, list, data } = setUp();
  const { outs } = await serve("one");
  await waitFor(outs.status, "stopped");
  const model = await list("TextToSpeechModel@1").use(null);
  expect(await outs.status.get()).toBe("ready");
  expect(await textOf(model.speak("Hello", null))).toBe("Hello");

  const voice = voiceOf("a b", { "plugin-one/model": { speed: 2, other: 3 }, "plugin-two/model": { speed: 4 } });
  expect(await textOf(model.speak("Hi ", voice))).toBe('Hi a b|{"speed":2}|new');
  await model.learn(voice);
  expect(await textOf(model.speak("Hi ", voice))).toBe('Hi a b|{"speed":2}|kept');
  expect(readdirSync(join(data, "one/samples")).sort()).toEqual([`${voice.id}.kept`, `${voice.id}.wav`]);
  expect(await problemOf(textOf(model.speak("fail", null)))).toBe("one: It cannot say this");
  expect(await textOf(model.speak("Still here", null))).toBe("Still here");
});

test("speech is written, also from two channels", async () => {
  const { serve, list } = setUp();
  await serve("ear", { type: "SpeechToTextModel@1" });
  const model = await list("SpeechToTextModel@1").use(null);
  expect(await model.hear({ sampleRate: 8000, channels: 2, samples: Int16Array.from([10, 20, -5, -5]) })).toBe("8000 15 -5");
  expect(await problemOf(model.hear({ sampleRate: 8000, channels: 1, samples: Int16Array.from([1]) }))).toBe("ear: Too short");
});

test("noise is removed, and the answer has one channel", async () => {
  const { serve, list } = setUp();
  await serve("broom", { type: "NoiseSuppressionModel@1" });
  const model = await list("NoiseSuppressionModel@1").use(null);
  const cleaned = await model.clean({ sampleRate: 8000, channels: 2, samples: Int16Array.from([1000, 3000, -400, -400]) });
  expect(cleaned).toEqual({ sampleRate: 8000, channels: 1, samples: Int16Array.from([1000, -200]) });
  expect(await problemOf(model.clean({ sampleRate: 8000, channels: 1, samples: Int16Array.from([1]) }))).toBe("broom: Too short");
  expect(await problemOf(model.hear(cleaned))).toBe("broom: There is nothing here");
});

test("what nobody needs any more is stopped", async () => {
  const { serve, list, data } = setUp();
  await serve("one");
  const model = await list("TextToSpeechModel@1").use(null);
  const voice = voiceOf("x");
  const control = new AbortController();
  let count = 0;
  const reading = (async () => {
    for await (const _ of model.speak("slowly, slowly, slowly, slowly, slowly, slowly", voice, control.signal)) if (++count === 2) control.abort();
  })();
  expect(await problemOf(reading)).not.toBe("nothing");
  expect(await textOf(model.speak("Next", null))).toBe("Next");
  expect(await Bun.file(join(data, `one/samples/${voice.id}.stopped`)).text()).toBe("true");
});

test("the one with the highest priority is used, and another while it starts or fails", async () => {
  const { serve, list } = setUp();
  const small = await serve("small", { priority: 40 });
  const large = await serve("large", { priority: 60, wish: "slow" });
  const models = list("TextToSpeechModel@1");
  expect((await models.use(null)).name).toBe("small"); // It is ready first.
  await waitFor(large.outs.status, "ready", { withinMs: 4000 });
  expect((await models.use(null)).name).toBe("large");
  expect((await models.use(null, { except: new Set(["plugin-large/model"]) })).name).toBe("small");
  expect((await models.use("plugin-small/model")).name).toBe("small");
  await small.ins.priority.set(70);
  await Bun.sleep(50);
  expect((await models.use(null)).name).toBe("small");
  await small.ins.mode.set("off");
  await waitFor(small.outs.status, "stopped");
  expect((await models.use(null)).name).toBe("large");
  expect(await problemOf(models.use("plugin-small/model"))).toBe("All models for it have been turned off");
});

test("one that cannot start now is left out, and says why", async () => {
  const { serve, list } = setUp();
  let reason = "The graphics card is being used";
  const card = await serve("card", { priority: 60, whyNot: async () => reason });
  const models = list("TextToSpeechModel@1");
  expect(await problemOf(models.use(null))).toBe("card: The graphics card is being used");
  expect(await card.outs.status.get()).toBe("stopped");
  await serve("small", { priority: 40 });
  await Bun.sleep(50);
  expect((await models.use(null)).name).toBe("small");
  reason = "";
  await models.use(null);
  await waitFor(card.outs.status, "ready", { withinMs: 4000 });
  expect((await models.use(null)).name).toBe("card");
});

test("a program that stops is told about, and started again by the next question", async () => {
  const { serve, list } = setUp();
  const { outs } = await serve("one");
  const models = list("TextToSpeechModel@1");
  const model = await models.use(null);
  expect(await problemOf(textOf(model.speak("crash", null)))).toContain("one: ");
  await waitFor(outs.status, "error");
  expect(await outs.error.get()).toBe("Loading"); // The last thing that it wrote.
  expect(await textOf((await models.use(null)).speak("Back", null))).toBe("Back");
  const broken = await serve("broken", { wish: "broken" });
  expect(await problemOf(models.use("plugin-broken/model"))).toBe("broken: The file is damaged");
  expect(await broken.outs.status.get()).toBe("error");
});

test("it stops when it has not been used for a while, and always runs with `on`", async () => {
  const { serve, list } = setUp();
  const { ins, outs } = await serve("one", { minuteMs: 10 });
  await list("TextToSpeechModel@1").use(null);
  await waitFor(outs.status, "stopped");
  await ins.mode.set("on");
  await waitFor(outs.status, "ready");
  await Bun.sleep(450);
  expect(await outs.status.get()).toBe("ready");
  await ins.mode.set("off");
  await waitFor(outs.status, "stopped");
  expect(await problemOf(outs.status.get().then(() => list("TextToSpeechModel@1").use(null)))).toBe("All models for it have been turned off");
});

test("what is missing is installed by somebody who may, and told about", async () => {
  const gate = { enter: () => {}, leave: () => {}, permissionsOf: ({ client }: { client: string }) => ({ ...NOTHING, share: ["*"], read: ["*"], use: ["*"], create: ["*"], system: client === "user" }) };
  const { serve, list, data, connect } = setUp(gate as unknown as Gate);
  const file = join(data, "model.bin");
  let problem = "No internet";
  const { outs, calls } = await serve("one", {
    install: {
      needs: "1 MB from example.com",
      isThere: () => existsSync(file),
      async run(tell) {
        tell("1 MB of 1 MB");
        await Bun.sleep(40);
        if (problem) throw new Error(problem);
        writeFileSync(file, "");
      },
    },
  });
  await waitFor(outs.status, "missing");
  const models = list("TextToSpeechModel@1");
  expect(await problemOf(models.use(null))).toBe("one must be installed first, in the app Audio");
  expect(await problemOf(connect("guest").object("plugin-one/model", "TextToSpeechModel@1").calls.install())).toContain("system");
  await calls.install();
  await waitFor(outs.progress, "1 MB of 1 MB");
  expect(await problemOf(calls.install())).toContain("being installed already");
  await waitFor(outs.error, "It could not be installed: No internet");
  problem = "";
  await calls.install();
  await waitFor(outs.status, "stopped");
  expect((await models.use(null)).name).toBe("one");
});

test("requests need the token, and cannot reach other files", async () => {
  const { serve, list } = setUp();
  const { outs } = await serve("one");
  const { url, token } = await list("TextToSpeechModel@1").use(null);
  expect((await fetch(`${url}/speak`, { method: "POST", body: "{}" })).status).toBe(401);
  const ask = (path: string, body: BodyInit, method = "POST") =>
    fetch(`${url}${path}`, { method, body, headers: { authorization: `Bearer ${token}` } });
  expect((await ask("/speak", JSON.stringify({ text: "x", voice: { id: "../../secret" } }))).status).toBe(500);
  expect((await ask("/samples/..%2Fx", wav, "PUT")).status).toBe(404);
  expect((await ask(`/samples/${"a".repeat(64)}`, "not a sound", "PUT")).status).toBe(500);
  expect((await ask("/speak", JSON.stringify({ text: "x".repeat(6000) }))).status).toBe(400);
  expect((await ask("/hear", wav)).status).toBe(404);
  expect(await outs.status.get()).toBe("ready");
});
