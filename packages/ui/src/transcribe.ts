// Writes what is said in a recording, with the same node that hears people (DESIGN 14.11).

import { randomId, type AudioFrame } from "@mixion/core";
import type { DefinitionOf, Hub, RemoteObject } from "@mixion/sdk";

type Ear = RemoteObject<DefinitionOf<"SpeechToText@1">>;

/** Audio that waits for too long is thrown away, so it is not sent all at once. */
const FRAME_SECONDS = 0.5;
const FRAME_MS = 10;
/** The model may have to start first. */
const LONGEST_MS = 60_000;

export async function transcribe(hub: Hub, recording: AudioFrame): Promise<string> {
  const source = await hub.share("AudioStation@1", { key: `recording-${randomId()}`, name: "A recording", internal: true });
  let ear: Ear | null = null;
  try {
    ear = (await hub.create("SpeechToText@1", { parent: source.id, internal: true })) as Ear;
    const { outs, events, ins } = ear;
    const { audio } = source.outs;
    const text = new Promise<string>((resolve, reject) => {
      setTimeout(() => reject(new Error("Writing the text takes too long")), LONGEST_MS);
      events.transcribed.subscribe(({ text }) => resolve(text));
      outs.error.subscribe((problem) => problem && reject(new Error(problem)));
    });
    text.catch(() => {});
    const write = async () => {
      const { sampleRate, channels, samples } = recording;
      const size = Math.round(sampleRate * FRAME_SECONDS) * channels;
      for (let at = 0; at < samples.length; at += size) {
        const frame = { sampleRate, channels, samples: samples.slice(at, at + size) };
        audio.write(frame, { start: at === 0, end: at + size >= samples.length });
        await new Promise((resolve) => setTimeout(resolve, FRAME_MS));
      }
    };
    audio.onDemand(({ active }) => void (active && write()));
    await hub.link(audio, ins.audio);
    return await text;
  } finally {
    if (ear) void hub.removeObject(ear.id).catch(() => {});
    void source.remove().catch(() => {});
  }
}
