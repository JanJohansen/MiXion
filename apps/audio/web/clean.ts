// Makes a sample for a voice better: noise is removed, and speech gets the same level in all of them
// (DESIGN 14.11). Speech that a model makes is not changed, since it would have to wait for all of it.

import type { Sound } from "@mixion/core";

/** RNNoise works with this rate, and pieces of 10 ms. */
export const NOISE_RATE = 48_000;
/** -20 dBFS for speech, and at most -1 dBFS for the loudest sample. */
const SPEECH_LEVEL = 0.1 * 32_767;
const LOUDEST = 0.89 * 32_767;
/** More would only make noise louder. */
const MOST_GAIN = 20;

/** Of samples from -1 to 1, with the rate of RNNoise. The library is only loaded when it is needed. */
export async function removeNoise(samples: Float32Array): Promise<Float32Array> {
  const { Rnnoise } = await import("@shiguredo/rnnoise-wasm");
  const rnnoise = await Rnnoise.load();
  const state = rnnoise.createDenoiseState();
  const size = rnnoise.frameSize;
  const cleaned = new Float32Array(samples.length);
  const frame = new Float32Array(size);
  try {
    for (let at = 0; at < samples.length; at += size) {
      frame.fill(0);
      // It expects the numbers of 16 bits.
      for (let index = 0; index < size && at + index < samples.length; index++) frame[index] = samples[at + index]! * 32_768;
      state.processFrame(frame);
      for (let index = 0; index < size && at + index < samples.length; index++) cleaned[at + index] = frame[index]! / 32_768;
    }
  } finally {
    state.destroy();
  }
  return cleaned;
}

/** The loudness of each 20 ms of a sound with one channel. */
export function levelsOf({ sampleRate, samples }: Sound): number[] {
  const size = Math.round(sampleRate / 50);
  const levels: number[] = [];
  for (let at = 0; at + size <= samples.length; at += size) {
    let sum = 0;
    for (let index = at; index < at + size; index++) sum += samples[index]! ** 2;
    levels.push(Math.sqrt(sum / size));
  }
  return levels;
}

/** Where somebody speaks: what is not much quieter than the loudest. */
export const isSpeech = (level: number, loudest: number) => level > loudest / 20;

/** Speech gets the same level, measured only where somebody speaks, so pauses do not count. */
export function evenOut(sound: Sound): Sound {
  const levels = levelsOf(sound);
  const loudest = Math.max(0, ...levels);
  const speech = levels.filter((level) => isSpeech(level, loudest));
  if (speech.length === 0) return sound;
  const level = Math.sqrt(speech.reduce((sum, one) => sum + one ** 2, 0) / speech.length);
  let peak = 0;
  for (const sample of sound.samples) peak = Math.max(peak, Math.abs(sample));
  const gain = Math.min(SPEECH_LEVEL / level, LOUDEST / peak, MOST_GAIN);
  return { ...sound, samples: Int16Array.from(sound.samples, (sample) => Math.round(sample * gain)) };
}
