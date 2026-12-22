// The program that has the model. It is a process of its own, so that all of its memory is free
// again when it stops, and an error in it does not stop anything else.

import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import type { Json, AudioFrame } from "@mixion/core";
import { type Message, messageReader, packMessage } from "./messages";

/** A voice, as the program gets it. */
export interface WorkerVoice {
  /** Is another one when the sample or its text is, so it can be the name of a file. */
  id: string;
  /** The path of a WAV file. */
  sample: string;
  text: string;
  settings: Record<string, Json>;
  /** The path of a file without an ending, where it can keep what it has worked out about the voice. */
  keep: string;
}

interface Waiting {
  resolve(result: Message): void;
  reject(error: Error): void;
  onAudio(frame: AudioFrame): void;
}

export interface WorkerOptions {
  command: string[];
  env?: Record<string, string>;
  onLine?: (text: string) => void;
}

export class ModelWorker {
  readonly #child: Bun.Subprocess<"pipe", "pipe", "pipe">;
  readonly #waiting = new Map<number, Waiting>();
  #nextId = 1;
  #lastLine = "";
  /** Fails if it stops before it is ready. */
  readonly ready: Promise<void>;
  /** The last thing that it wrote, and its code. */
  readonly exited: Promise<string>;

  constructor({ command, env = {}, onLine }: WorkerOptions) {
    const own = Object.entries(process.env).filter(([name]) => !name.startsWith("MIXION_"));
    const child = Bun.spawn(command, {
      env: { ...Object.fromEntries(own), ...env },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
      windowsHide: true,
    });
    this.#child = child;
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    this.ready = promise;
    this.ready.catch(() => {}); // Somebody may only look at `exited`.
    createInterface({ input: Readable.fromWeb(child.stderr as never) }).on("line", (line) => {
      const text = Bun.stripANSI(line).trim();
      if (!text) return;
      this.#lastLine = text.slice(0, 500);
      onLine?.(text);
    });
    const read = messageReader((message, bytes) => {
      if (message.op === "ready") return resolve();
      const waiting = this.#waiting.get(message.id ?? 0);
      if (!waiting) return;
      if (message.op === "audio") {
        const samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1);
        return waiting.onAudio({ sampleRate: message.sampleRate as number, channels: 1, samples });
      }
      this.#waiting.delete(message.id!);
      if (message.op === "failed") waiting.reject(new Error(String(message.problem)));
      else waiting.resolve(message);
    });
    const reading = (async () => {
      for await (const chunk of child.stdout) read(chunk);
    })().catch((error: Error) => {
      // It wrote something else. Nothing that comes after can be trusted.
      this.#lastLine = `It cannot be understood: ${error.message}`;
      child.kill();
    });
    this.exited = child.exited.then(async (code) => {
      await reading;
      const problem = this.#lastLine || `It stopped with code ${code}`;
      const error = new Error(problem);
      reject(error);
      for (const waiting of this.#waiting.values()) waiting.reject(error);
      this.#waiting.clear();
      return problem;
    });
  }

  /** Resolves with the answer. Audio that comes before it is given to `onAudio`. */
  ask(message: Message, { bytes, onAudio = () => {}, signal }: { bytes?: Uint8Array; onAudio?: (frame: AudioFrame) => void; signal?: AbortSignal } = {}): Promise<Message> {
    if (signal?.aborted || this.#child.exitCode !== null) return Promise.reject(new Error("It was stopped"));
    const id = this.#nextId++;
    return new Promise<Message>((resolve, reject) => {
      const onAbort = () => {
        if (!this.#waiting.delete(id)) return;
        this.#send({ op: "cancel", id });
        reject(new Error("It was stopped"));
      };
      const end = () => signal?.removeEventListener("abort", onAbort);
      this.#waiting.set(id, {
        resolve: (result) => (end(), resolve(result)),
        reject: (error) => (end(), reject(error)),
        onAudio,
      });
      signal?.addEventListener("abort", onAbort);
      this.#send({ ...message, id }, bytes);
    });
  }

  /** It ends when its input does, also if this program is killed. */
  async stop(graceMs = 3000): Promise<void> {
    await this.#child.stdin.end();
    const timer = setTimeout(() => this.#child.kill(), graceMs);
    await this.exited;
    clearTimeout(timer);
  }

  #send(message: Message, bytes?: Uint8Array): void {
    this.#child.stdin.write(packMessage(message, bytes));
    void this.#child.stdin.flush();
  }
}
