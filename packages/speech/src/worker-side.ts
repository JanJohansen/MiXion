// For programs with a model that are written in TypeScript: the other end of worker.ts.

import { type Message, messageReader, packMessage } from "./messages";
import type { WorkerVoice } from "./worker";

export interface Work {
  hear?(speech: { sampleRate: number; samples: Float32Array }): Promise<string>;
  /** Removes noise. Its answer is as long as the sound, and not later than it. */
  clean?(sound: { sampleRate: number; samples: Float32Array }): Promise<{ sampleRate: number; samples: Float32Array }>;
  /** Gives the sound in pieces. `isStopped` tells that nobody needs the rest. */
  speak?(text: string, voice: WorkerVoice | null, onSound: (samples: Float32Array, sampleRate: number) => void, isStopped: () => boolean): Promise<void>;
  /** Works out what a voice needs, so that the first sentence does not wait for it. */
  learn?(voice: WorkerVoice): Promise<void>;
}

/** One thing at a time, in the order that they came. It never returns. */
export function serveWork(work: Work): void {
  const send = (message: Message, bytes?: Uint8Array) => void process.stdout.write(packMessage(message, bytes));
  const sendSound = (id: number, samples: Float32Array, sampleRate: number) => {
    const whole = Int16Array.from(samples, (sample) => Math.round(Math.max(-1, Math.min(1, sample)) * 32_767));
    send({ op: "sound", id, sampleRate }, new Uint8Array(whole.buffer));
  };
  const samplesIn = (bytes: Uint8Array) => Float32Array.from(new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1), (sample) => sample / 32_768);
  const stopped = new Set<number>();
  let last = Promise.resolve();

  const answer = async ({ op, id, text, voice, sampleRate }: Message, bytes: Uint8Array): Promise<Message> => {
    const known = (voice ?? null) as WorkerVoice | null;
    if (op === "hear" && work.hear) {
      return { op: "done", text: await work.hear({ sampleRate: sampleRate as number, samples: samplesIn(bytes) }) };
    }
    if (op === "clean" && work.clean) {
      const cleaned = await work.clean({ sampleRate: sampleRate as number, samples: samplesIn(bytes) });
      sendSound(id!, cleaned.samples, cleaned.sampleRate);
      return { op: "done" };
    }
    if (op === "speak" && work.speak) {
      const onSound = (samples: Float32Array, rate: number) => {
        if (!stopped.has(id!)) sendSound(id!, samples, rate);
      };
      await work.speak(text as string, known, onSound, () => stopped.has(id!));
      return { op: "done" };
    }
    if (op === "learn" && work.learn && known) await work.learn(known);
    return { op: "done" };
  };

  const read = messageReader((message, bytes) => {
    const id = message.id!;
    if (message.op === "cancel") return void stopped.add(id);
    last = last.then(async () => {
      if (!stopped.has(id)) {
        try {
          send({ ...(await answer(message, bytes)), id });
        } catch (error) {
          send({ op: "failed", id, problem: (error as Error).message });
        }
      }
      stopped.delete(id);
    });
  });
  process.stdin.on("data", (piece: Buffer) => read(new Uint8Array(piece)));
  process.stdin.on("end", () => process.exit());
  send({ op: "ready" });
}
