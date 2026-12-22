// For programs with a model that are written in TypeScript: the other end of worker.ts.

import { type Message, messageReader, packMessage } from "./messages";
import type { WorkerVoice } from "./worker";

export interface Work {
  hear?(speech: { sampleRate: number; samples: Float32Array }): Promise<string>;
  /** Removes noise. Its answer is as long as the audio, and not later than it. */
  clean?(audio: { sampleRate: number; samples: Float32Array }): Promise<{ sampleRate: number; samples: Float32Array }>;
  /** Gives the audio in frames. `isStopped` tells that nobody needs the rest. */
  speak?(text: string, voice: WorkerVoice | null, onAudio: (samples: Float32Array, sampleRate: number) => void, isStopped: () => boolean): Promise<void>;
  /** Works out what a voice needs, so that the first sentence does not wait for it. */
  learn?(voice: WorkerVoice): Promise<void>;
}

/** One thing at a time, in the order that they came. It never returns. */
export function serveWork(work: Work): void {
  const send = (message: Message, bytes?: Uint8Array) => void process.stdout.write(packMessage(message, bytes));
  const sendAudio = (id: number, samples: Float32Array, sampleRate: number) => {
    const whole = Int16Array.from(samples, (sample) => Math.round(Math.max(-1, Math.min(1, sample)) * 32_767));
    send({ op: "audio", id, sampleRate }, new Uint8Array(whole.buffer));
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
      sendAudio(id!, cleaned.samples, cleaned.sampleRate);
      return { op: "done" };
    }
    if (op === "speak" && work.speak) {
      const onAudio = (samples: Float32Array, rate: number) => {
        if (!stopped.has(id!)) sendAudio(id!, samples, rate);
      };
      await work.speak(text as string, known, onAudio, () => stopped.has(id!));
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
  process.stdin.on("data", (chunk: Buffer) => read(new Uint8Array(chunk)));
  process.stdin.on("end", () => process.exit());
  send({ op: "ready" });
}
