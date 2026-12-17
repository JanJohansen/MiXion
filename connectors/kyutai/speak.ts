// Starts Kyutai's program, and lets it read aloud: bun speak.ts <the place as JSON>
//
// The program answers requests by HTTP, and gets files about voices from here in the same way. It
// keeps those that it has been given, so each voice is sent once.

import { randomBytes } from "node:crypto";
import { existsSync, renameSync, rmSync } from "node:fs";
import type { WorkerVoice } from "@mixion/speech";
import { serveWork } from "@mixion/speech/worker";
import type { Place } from "./install";

const { program, config, voice: ownVoice, copiesWith }: Place = JSON.parse(process.argv[2]!);
/** Of a WAV file, as the program writes it. */
const HEADER_BYTES = 44;
const RATE_AT = 24;

// --- The program ---

const child = Bun.spawn([...program, "serve", "--host", "127.0.0.1", "--port", "0", "--config", config, "--default-voice", ownVoice], {
  stdin: "ignore",
  stdout: "pipe",
  stderr: "pipe",
  windowsHide: true,
});
// It must not go on alone.
process.on("exit", () => child.kill());

const address = await new Promise<string>((resolve) => {
  const read = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder();
    let rest = "";
    for await (const piece of stream) {
      const lines = (rest + decoder.decode(piece, { stream: true })).split(/\r?\n/);
      rest = lines.pop()!;
      for (const line of lines) {
        // The last line tells why, if it stops.
        console.error(line);
        const [found] = /http:\/\/127\.0\.0\.1:\d+/.exec(line) ?? [];
        if (found) resolve(found);
      }
    }
    if (rest) console.error(rest);
  };
  const reading = Promise.all([read(child.stdout), read(child.stderr)]);
  void child.exited.then(async () => {
    await reading;
    process.exit(1);
  });
});

// --- Voices ---

const secret = randomBytes(16).toString("hex");
const files = new Map<string, string>();
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const [, given, id = ""] = new URL(request.url).pathname.split("/");
    const file = given === secret ? files.get(id) : undefined;
    return file ? new Response(Bun.file(file)) : new Response("", { status: 404 });
  },
});

/** The address of what is known about a voice, which is worked out if it has not been before. */
async function addressOf({ id, sample, keep }: WorkerVoice): Promise<string> {
  if (!copiesWith) throw new Error("It cannot copy voices without a token from Hugging Face, see its settings");
  const file = `${keep}.${copiesWith}.safetensors`;
  if (!existsSync(file)) {
    const part = `${keep}.${copiesWith}.part.safetensors`;
    const work = Bun.spawn([...program, "export-voice", "--quiet", "--config", config, sample, part], {
      stdin: "ignore",
      stdout: "ignore",
      stderr: "pipe",
      windowsHide: true,
    });
    const problem = await new Response(work.stderr).text();
    if ((await work.exited) !== 0 || !existsSync(part)) {
      rmSync(part, { force: true });
      throw new Error(`The voice cannot be used: ${problem.trim().split("\n").at(-1)?.slice(0, 300) || "nobody knows why"}`);
    }
    renameSync(part, file);
  }
  const name = `${id}.safetensors`;
  files.set(name, file);
  return `http://127.0.0.1:${server.port}/${secret}/${name}`;
}

// --- Speech ---

async function speak(
  text: string,
  voice: WorkerVoice | null,
  onSound: (samples: Float32Array, sampleRate: number) => void,
  isStopped: () => boolean,
): Promise<void> {
  const form = new FormData();
  form.set("text", text);
  if (voice) form.set("voice_url", await addressOf(voice));
  const control = new AbortController();
  const answer = await fetch(`${address}/tts`, { method: "POST", body: form, signal: control.signal });
  if (!answer.ok || !answer.body) throw new Error(`It cannot say this (${answer.status})`);
  let rest = new Uint8Array();
  let sampleRate = 0;
  for await (const piece of answer.body) {
    if (isStopped()) return control.abort();
    const bytes = new Uint8Array(rest.length + piece.length);
    bytes.set(rest);
    bytes.set(piece, rest.length);
    const view = new DataView(bytes.buffer);
    let from = 0;
    if (sampleRate === 0) {
      rest = bytes;
      if (bytes.length < HEADER_BYTES) continue;
      sampleRate = view.getUint32(RATE_AT, true);
      from = HEADER_BYTES;
    }
    // A piece can end in the middle of a sample.
    const count = (bytes.length - from) >> 1;
    rest = bytes.slice(from + count * 2);
    if (count > 0) onSound(Float32Array.from({ length: count }, (_, at) => view.getInt16(from + at * 2, true) / 32_767), sampleRate);
  }
}

// The first time is slower.
await speak("Yes.", null, () => {}, () => false);
serveWork({ speak, learn: async (voice) => void (await addressOf(voice)) });
