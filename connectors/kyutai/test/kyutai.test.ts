import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { ModelList, type ReadyModel, sampleId, type VoiceChoice, writeWav } from "@mixion/speech";
import { type Files, sizeOf } from "@mixion/speech/download";
import { startConnector } from "../connector";
import { MODEL, programFor, VARIANTS } from "../files";
import { findPlace, needsOf } from "../install";

const cleanUps: (() => unknown)[] = [];
afterEach(async () => {
  for (const action of cleanUps.splice(0).reverse()) await action();
});

function newFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "mixion-kyutai-"));
  cleanUps.push(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return folder;
}

async function start(copiesWith: string | null) {
  const data = newFolder();
  const hub = createHub({ uid: "plugin-kyutai" });
  cleanUps.push(() => hub.close());
  const place = { program: [process.execPath, join(import.meta.dir, "fake.ts")], config: "x.yaml", voice: "alba", copiesWith };
  const connector = await startConnector(hub, { token: "", data, log: () => {}, place });
  cleanUps.push(() => connector.stop());
  const models = new ModelList(hub, "TextToSpeechModel@1");
  cleanUps.push(() => models.stop());
  return { data, hub, models };
}
const voiceOf = (length: number): VoiceChoice => {
  const wav = writeWav({ sampleRate: 8000, channels: 1, samples: new Int16Array(length) });
  return { id: sampleId(wav, "Yes."), text: "Yes.", wav: () => wav, settings: {} };
};
async function said(model: ReadyModel, text: string, voice: VoiceChoice | null = null): Promise<string> {
  let all = "";
  for await (const { sampleRate, samples } of model.speak(text, voice)) {
    expect(sampleRate).toBe(24_000);
    all += String.fromCharCode(...samples);
  }
  return all;
}

/** `expect(…).rejects` waits without letting a server in this process answer. */
const problemOf = (work: Promise<unknown>) => work.then(() => "nothing", ({ message }: Error) => message);

test("it speaks with its own voice and with ours, and works each of them out once", async () => {
  const { models, data } = await start("abcd1234");
  const model = await models.use("plugin-kyutai/pocket-100m");
  expect(model.name).toBe("Pocket 100M");
  expect(await said(model, "Hello")).toBe("Hello|own");
  const [one, other] = [voiceOf(100), voiceOf(200)];
  await model.learn(one);
  expect(readdirSync(join(data, "100m/samples")).filter((name) => name.endsWith(".safetensors"))).toEqual([`${one.id}.abcd1234.safetensors`]);
  expect(await said(model, "A", one)).toBe("A|voice of 244, 1");
  // One that it has not learned before.
  expect(await said(model, "B", other)).toBe("B|voice of 444, 2");
  expect(await said(model, "C", one)).toBe("C|voice of 244, 1");
});

test("it says what is wrong, and goes on", async () => {
  const { models } = await start("abcd1234");
  const model = await models.use("plugin-kyutai/pocket-18m");
  expect(await problemOf(said(model, "Hello", voiceOf(1)))).toContain("the sample is too short");
  expect(await problemOf(said(model, "fail"))).toContain("It cannot say this (500)");
  expect(await said(model, "Hello")).toBe("Hello|own");
});

test("without the model with terms, it does not pretend to copy a voice", async () => {
  const { models } = await start(null);
  const model = await models.use("plugin-kyutai/pocket-18m");
  expect(await problemOf(said(model, "Hello", voiceOf(100)))).toContain("without a token");
  expect(await said(model, "Hello")).toBe("Hello|own");
});

test("when the program stops, so does the model, which tells why", async () => {
  const { hub, models } = await start(null);
  const model = await models.use("plugin-kyutai/pocket-18m");
  expect(await problemOf(said(model, "crash"))).not.toBe("nothing");
  const { outs } = hub.object("plugin-kyutai/pocket-18m", "TextToSpeechModel@1");
  await waitFor(outs.state, "failed");
  expect(await outs.problem.get()).toContain("out of memory");
});

test("the files come from versions that cannot change", () => {
  for (const { common, open, withTerms } of VARIANTS) {
    for (const { from, files } of [common, open, withTerms]) {
      expect(from).toMatch(/^https:\/\/huggingface\.co\/kyutai\/.+\/resolve\/[0-9a-f]{40}\//);
      for (const { sha256, gitId } of files) expect(sha256 ?? gitId).toMatch(/^([0-9a-f]{64}|[0-9a-f]{40})$/);
    }
  }
  expect(VARIANTS.map(({ open }) => sizeOf(open))).toEqual(["219 MB", "112 MB"]);
  expect(programFor("win32", "x64")?.path).toBe("pocket-tts-3.3.0-x86_64-pc-windows-msvc/pocket-tts.exe");
  expect(programFor("linux", "arm64")?.path).toBe("pocket-tts-3.3.0-aarch64-unknown-linux-gnu/pocket-tts");
  expect(programFor("sunos", "x64")).toBeNull();
});

test("a token asks for the model that can copy voices, which is kept without one", () => {
  const root = join(newFolder(), "with space");
  const variant = VARIANTS[1]!;
  const program = programFor("linux", "x64")!;
  const put = (path: string, size: number) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), "");
    // As large as the real one, without its content.
    truncateSync(join(root, path), size);
  };
  const putAll = ({ folder, files }: Files) => files.forEach(({ path, size }) => put(join(folder, path), size));
  expect(findPlace(root, variant, program, "")).toBeNull();
  put(join("program", program.path), 1);
  putAll(variant.common);
  putAll(variant.open);
  const place = findPlace(root, variant, program, "")!;
  expect(place.copiesWith).toBeNull();
  const config = Bun.YAML.parse(readFileSync(place.config, "utf8")) as any;
  expect(config.weights_path).toBe(join(root, "open", MODEL).replaceAll("\\", "/"));
  expect(config.flow_lm.lookup_table.tokenizer_path).toEndWith("/with space/common/tokenizer.model");
  expect(findPlace(root, variant, program, "a-token")).toBeNull();
  putAll(variant.withTerms);
  expect(findPlace(root, variant, program, "a-token")!.copiesWith).toBe("95745dce");
  expect(findPlace(root, variant, program, "")!.copiesWith).toBe("95745dce");
  expect(needsOf(variant, "")).toContain("a voice of its own");
  expect(needsOf(variant, "a-token")).not.toContain("a-token");
});
