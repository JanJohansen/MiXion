// Shares a model, starts and stops the program that has it, and answers requests (DESIGN 14.11).

import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Json, MixionError, type PortType, type AudioFrame } from "@mixion/core";
import type { DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import { mono, readWav, writeWav } from "./wav";
import { ModelWorker, type WorkerVoice } from "./worker";

export interface ModelOptions {
  type: "SpeechToTextModel@1" | "TextToSpeechModel@1" | "NoiseSuppressionModel@1";
  key: string;
  name: string;
  runsOn: "processor" | "graphics";
  /** The first value. People and flows can change it. */
  priority: number;
  /** The command that starts the program with the model. It must understand worker.ts. */
  command: () => string[];
  env?: Record<string, string>;
  /** A folder for samples of voices, and for what the program works out about them. */
  data: string;
  /** What can be set for it in each voice. */
  settings?: Record<string, PortType & { default?: Json; label?: string; description?: string }>;
  install: {
    /** What it would get, how much, and from where. */
    needs: string;
    isThere: () => boolean;
    run: (tell: (progress: string) => void, signal: AbortSignal) => Promise<void>;
  };
  /** Why it should not start now with the mode `auto`, or an empty text. */
  whyNot?: () => Promise<string>;
  log?: (text: string) => void;
  /** Times that tests make shorter. */
  minuteMs?: number;
  prepareMs?: number;
  lookMs?: number;
}

export interface AudioModel {
  stop(): Promise<void>;
}

const DAY = 24 * 60 * 60 * 1000;
/** Samples that nobody has used for this long are deleted. They are sent again if they are needed. */
const KEEP_DAYS = 30;
const LONGEST_TEXT = 5000;
const LARGEST_BODY = 64 * 1024 * 1024;
const SAMPLE = /^[0-9a-f]{64}$/;

type Shared = OwnedObject<DefinitionOf<"TextToSpeechModel@1">>;

export async function serveModel(hub: Hub, options: ModelOptions): Promise<AudioModel> {
  const { type, key, name, data, install, whyNot = async () => "", log = console.log } = options;
  // The hub gives up on a call after 30 seconds.
  const { minuteMs = 60_000, prepareMs = 20_000, lookMs = 5000 } = options;
  const { ins, outs, calls } = (await hub.share(type, {
    key,
    name,
    persist: true, // Its priority and mode.
    ins: { priority: options.priority },
    outs: {
      runsOn: options.runsOn,
      needs: install.needs,
      ...(type === "TextToSpeechModel@1" && { settings: options.settings ?? {} }),
    },
  })) as unknown as Shared;

  let worker: ModelWorker | null = null;
  let isReady = false;
  let isStopped = false;
  let starting: Promise<void> | null = null;
  let installing: AbortController | null = null;
  let [active, lastUsed] = [0, Date.now()];
  const mode = () => ins.mode.value ?? "auto";

  function show(status: "missing" | "installing" | "stopped" | "starting" | "ready" | "error", error = ""): void {
    isReady = status === "ready";
    outs.status.set(status);
    outs.error.set(error);
    if (status !== "installing") outs.progress.set("");
  }
  const rest = () => show(install.isThere() ? "stopped" : "missing");

  /** Resolves when it is ready, and fails if it cannot be. */
  function start(): Promise<void> {
    if (isReady) return Promise.resolve();
    return (starting ??= (async () => {
      try {
        if (installing) throw new Error("It is being installed");
        if (!install.isThere()) {
          show("missing");
          throw new Error("It must be installed first");
        }
        const reason = mode() === "auto" ? await whyNot() : "";
        if (reason) {
          show("stopped", reason);
          throw new Error(reason);
        }
        show("starting");
        const started = new ModelWorker({ command: options.command(), env: options.env ?? {} });
        worker = started;
        void started.exited.then((problem) => {
          if (worker !== started) return; // We asked it to.
          worker = null;
          if (!isStopped) {
            log(`${name} stopped: ${problem}`);
            show("error", problem);
          }
        });
        await started.ready;
        if (worker !== started) throw new Error("It was stopped");
        lastUsed = Date.now();
        show("ready");
        log(`${name} is ready`);
      } finally {
        starting = null;
      }
    })());
  }

  async function end(): Promise<void> {
    const running = worker;
    worker = null;
    if (!running) return;
    if (!isStopped) rest();
    await running.stop();
  }

  const refuseIfOff = () => {
    if (mode() === "off") throw new MixionError("failed", `${name} has been turned off`);
  };

  ins.mode.onChange(() => {
    lastUsed = Date.now();
    if (mode() === "off") void end().then(() => installing || rest());
    else if (mode() === "on") start().catch(() => {});
  });
  calls.prepare.handle(async () => {
    refuseIfOff();
    lastUsed = Date.now();
    const begun = start();
    begun.catch(() => {});
    const isDone = await Promise.race([begun.then(() => true), Bun.sleep(prepareMs).then(() => false)]);
    return { isReady: isDone };
  });

  calls.install.handle((_, { may }) => {
    if (!may.includes("system")) throw new MixionError("denied", "This needs the permission `system`, since it gets programs or models from the internet");
    if (installing) throw new MixionError("failed", "It is being installed already");
    const control = new AbortController();
    installing = control;
    void (async () => {
      try {
        await end();
        show("installing");
        await install.run((progress) => outs.progress.set(progress), control.signal);
        if (!install.isThere()) throw new Error("Something is still missing");
        rest();
        log(`${name} has been installed`);
      } catch (error) {
        if (!isStopped) show("missing", `It could not be installed: ${(error as Error).message}`);
      }
      installing = null;
      if (mode() === "on" && !isStopped) start().catch(() => {});
    })();
  });

  // --- Requests (DESIGN 14.11) ---

  const secret = randomBytes(24).toString("hex");
  calls.token.handle(() => ({ token: secret }));
  const samples = join(data, "samples");
  mkdirSync(samples, { recursive: true });
  removeOld(samples);
  const samplePath = (id: string) => join(samples, `${id}.wav`);

  /** Null if the sample must be sent first. */
  function voiceFrom(given: any): WorkerVoice | null | undefined {
    if (!given) return undefined;
    const { id, text, settings } = given;
    if (!SAMPLE.test(id)) throw new Error("The voice is not valid");
    const sample = samplePath(id);
    if (!existsSync(sample)) return null;
    utimesSync(sample, new Date(), new Date());
    const known = Object.entries(settings ?? {}).filter(([name]) => Object.hasOwn(options.settings ?? {}, name));
    return { id, sample, text: String(text ?? ""), settings: Object.fromEntries(known) as Record<string, Json>, keep: join(samples, id) };
  }

  const fail = (status: number, problem: string) => Response.json({ problem }, { status });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    maxRequestBodySize: LARGEST_BODY,
    async fetch(request, server) {
      server.timeout(request, 0);
      // It also stops web pages, which cannot send this header to another address.
      if (request.headers.get("authorization") !== `Bearer ${secret}`) return fail(401, "The token is not valid");
      const { pathname } = new URL(request.url);
      active++;
      let isLeft = false;
      let isSpeaking = false;
      const leave = () => {
        if (isLeft) return;
        isLeft = true;
        active--;
        lastUsed = Date.now();
      };
      try {
        const [, sample] = /^\/samples\/(\w+)$/.exec(pathname) ?? [];
        if (sample && SAMPLE.test(sample) && request.method === "PUT") {
          const wav = await request.bytes();
          readWav(wav); // Only what is one.
          writeFileSync(samplePath(sample), wav);
          return new Response(null, { status: 204 });
        }
        if (request.method !== "POST") return fail(404, "There is nothing here");
        refuseIfOff();
        if (pathname === "/hear" && type === "SpeechToTextModel@1") {
          const { sampleRate, samples } = mono(readWav(await request.bytes()));
          await start();
          const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
          const { text } = await worker!.ask({ op: "hear", sampleRate }, { bytes, signal: request.signal });
          return Response.json({ text: String(text ?? "").trim() });
        }
        if (pathname === "/clean" && type === "NoiseSuppressionModel@1") {
          const { sampleRate, samples } = mono(readWav(await request.bytes()));
          await start();
          const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
          let cleaned: AudioFrame | null = null;
          await worker!.ask({ op: "clean", sampleRate }, { bytes, signal: request.signal, onAudio: (audio) => (cleaned = audio) });
          if (!cleaned) return fail(500, "It gave no audio");
          return new Response(writeWav(cleaned), { headers: { "content-type": "audio/wav" } });
        }
        if (["/speak", "/learn"].includes(pathname) && type === "TextToSpeechModel@1") {
          const { text = "", voice: given } = (await request.json()) as any;
          if (typeof text !== "string" || text.length > LONGEST_TEXT) return fail(400, "The text is too long");
          const voice = voiceFrom(given);
          if (voice === null) return fail(409, "The sample of the voice must be sent first");
          await start();
          if (pathname === "/learn") {
            await worker!.ask({ op: "learn", voice: voice ?? null }, { signal: request.signal });
            return new Response(null, { status: 204 });
          }
          isSpeaking = true;
          return await speak(worker!, text, voice ?? null, request.signal, leave);
        }
        return fail(404, "There is nothing here");
      } catch (error) {
        return fail(500, (error as Error).message);
      } finally {
        if (!isSpeaking) leave(); // Audio goes on after this.
      }
    },
  });

  /** Answers when the first audio is there, so that a problem before it has a status of its own. */
  function speak(worker: ModelWorker, text: string, voice: WorkerVoice | null, signal: AbortSignal, leave: () => void): Promise<Response> {
    const control = new AbortController();
    const stop = () => control.abort();
    signal.addEventListener("abort", stop);
    let output: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (controller) => void (output = controller), cancel: stop });
    const { promise, resolve, reject } = Promise.withResolvers<Response>();
    let isAnswered = false;
    const answer = (sampleRate: number) => {
      if (isAnswered) return;
      isAnswered = true;
      resolve(new Response(body, { headers: { "content-type": "application/octet-stream", "x-sample-rate": String(sampleRate) } }));
    };
    worker
      .ask(
        { op: "speak", text, voice },
        {
          signal: control.signal,
          onAudio({ sampleRate, samples }) {
            answer(sampleRate);
            output.enqueue(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength));
          },
        },
      )
      .then(
        () => {
          answer(24_000); // A text can be without any audio, such as "…".
          output.close();
        },
        (error: Error) => {
          reject(error);
          output.error(error);
        },
      )
      .catch(() => {}) // Whoever asked has left.
      .finally(() => {
        signal.removeEventListener("abort", stop);
        leave();
      });
    return promise;
  }

  outs.url.set(`http://127.0.0.1:${server.port}`);
  rest();
  if (mode() === "on") start().catch(() => {});

  const timer = setInterval(() => {
    const minutes = ins.stopAfter.value ?? 30;
    if (isReady && mode() === "auto" && minutes > 0 && active === 0 && Date.now() - lastUsed >= minutes * minuteMs) {
      log(`${name} stops, since nobody has used it for ${minutes} minutes`);
      void end();
    }
    // Somebody may have put the files there, or removed them.
    const status = outs.status.value;
    if ((status === "missing" && install.isThere()) || (status === "stopped" && !install.isThere())) rest();
  }, lookMs);

  return {
    async stop() {
      isStopped = true;
      clearInterval(timer);
      installing?.abort();
      await server.stop(true);
      await end();
    },
  };
}

function removeOld(folder: string): void {
  for (const file of readdirSync(folder)) {
    const path = join(folder, file);
    // What was worked out is as old as its sample, or newer.
    const sample = join(folder, `${file.slice(0, 64)}.wav`);
    const used = existsSync(sample) ? statSync(sample).mtimeMs : 0;
    if (Date.now() - used > KEEP_DAYS * DAY) rmSync(path, { force: true });
  }
}

/** The name of a sample: another one when the audio or the text is. */
export const sampleId = (wav: Uint8Array, text: string) => createHash("sha256").update(wav).update("\0").update(text).digest("hex");
