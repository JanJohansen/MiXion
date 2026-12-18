// The program that has Pocket TTS, and reads aloud: bun speak.ts <folder> <threads>

import { join } from "node:path";
import type { WorkerVoice } from "@mixion/speech";
import { serveWork } from "@mixion/speech/worker";
// @ts-expect-error It has no types.
import sherpa from "sherpa-onnx-node";
import { type Samples, startWithSilence } from "./silence";

const [, , folder = "", threads = "4"] = process.argv;
const file = (name: string) => join(folder, name);
/** It remembers what it has worked out about so many voices. */
const VOICES = 50;

const tts = await sherpa.OfflineTts.createAsync({
  model: {
    pocket: {
      lmMain: file("lm_main.int8.onnx"),
      lmFlow: file("lm_flow.int8.onnx"),
      encoder: file("encoder.onnx"),
      decoder: file("decoder.int8.onnx"),
      textConditioner: file("text_conditioner.onnx"),
      vocabJson: file("vocab.json"),
      tokenScoresJson: file("token_scores.json"),
      voiceEmbeddingCacheCapacity: VOICES,
    },
    numThreads: Number(threads),
    provider: "cpu",
  },
  maxNumSentences: 1,
});

const samples = new Map<string, Samples>();
function sampleOf(path: string): Samples {
  const known = samples.get(path) ?? startWithSilence(sherpa.readWave(path, false));
  samples.delete(path);
  samples.set(path, known);
  if (samples.size > VOICES) samples.delete(samples.keys().next().value!);
  return known;
}

async function speak(
  text: string,
  voice: WorkerVoice | null,
  onSound: (samples: Float32Array, sampleRate: number) => void,
  isStopped: () => boolean,
): Promise<void> {
  const sample = sampleOf(voice?.sample ?? file("test_wavs/bria.wav"));
  await tts.generateAsync({
    text,
    enableExternalBuffer: false,
    generationConfig: {
      speed: 1,
      referenceAudio: sample.samples,
      referenceSampleRate: sample.sampleRate,
      numSteps: Number(voice?.settings.steps ?? 2),
    },
    onProgress({ samples }: { samples: Float32Array }) {
      if (isStopped()) return false;
      onSound(samples, tts.sampleRate);
      return true;
    },
  });
}
const learn = (voice: WorkerVoice | null) => speak("Yes.", voice, () => {}, () => false);
// The first time is slower.
await learn(null);
serveWork({ speak, learn });
