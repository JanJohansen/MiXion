// Makes a sample for a voice better: noise is removed, and speech gets the same level in all of them
// (DESIGN 14.11). Speech that a model makes is not changed, since it would have to wait for all of it.

import type { AudioFrame } from "@mixion/core";

/** RNNoise works with this rate, and frames of 10 ms. */
export const NOISE_RATE = 48_000;
/** What it gives comes this many frames after what it was given. */
const LATE = 2;
/** -20 dBFS for speech, and at most -1 dBFS for the loudest sample. */
const SPEECH_LEVEL = 0.1 * 32_767;
const LOUDEST = 0.89 * 32_767;
/** More would only make noise louder. */
const MOST_GAIN = 20;

/** What RNNoise made of a recording, before it is mixed with the original. */
export interface Denoised {
  cleaned: Float32Array;
  /** For each frame of 10 ms, from 0 to 1: how likely it is that somebody speaks. */
  speech: Float32Array;
  /** The number of samples in a frame. */
  size: number;
}

/** How much of it is used. Both are from 0 to 1. */
export interface Cleaning {
  /** 1 is all that RNNoise has made, and 0 is the original. Less can sound more natural. */
  strength: number;
  /** How much quieter it becomes where nobody speaks, such as between words. */
  pauses: number;
}

/** Of samples from -1 to 1, with the rate of RNNoise. The library is only loaded when it is needed. */
export async function removeNoise(samples: Float32Array): Promise<Denoised> {
  const { Rnnoise } = await import("@shiguredo/rnnoise-wasm");
  const rnnoise = await Rnnoise.load();
  const state = rnnoise.createDenoiseState();
  const size = rnnoise.frameSize;
  const cleaned = new Float32Array(samples.length);
  const frames = Math.ceil(samples.length / size);
  const speech = new Float32Array(frames);
  const buffer = new Float32Array(size);
  try {
    // It gets silence at the end, until the last frame has come out.
    for (let frame = 0; frame < frames + LATE; frame++) {
      const from = frame * size;
      buffer.fill(0);
      // It expects the numbers of 16 bits.
      for (let index = 0; index < size && from + index < samples.length; index++) buffer[index] = samples[from + index]! * 32_768;
      const chance = state.processFrame(buffer);
      if (frame < LATE) continue;
      const to = (frame - LATE) * size;
      speech[frame - LATE] = chance;
      for (let index = 0; index < size && to + index < samples.length; index++) cleaned[to + index] = buffer[index]! / 32_768;
    }
  } finally {
    state.destroy();
  }
  return { cleaned, speech, size };
}

/** In seconds. A call to the hub has at most 1 MB, which is less than 8 seconds with this rate. */
const PART = 5;
/** A model needs a moment before it knows the noise, and can leave out the last 10 ms. */
const BEFORE = 1;
const AFTER = 0.1;
/** From one part to the next. */
const FADE = 0.02;

/** Lets a model work with a part at a time, and puts the parts together. All have the rate of RNNoise. */
export async function inParts(samples: Float32Array, work: (part: Float32Array) => Promise<Float32Array>): Promise<Float32Array> {
  const [size, before, after, fade] = [PART, BEFORE, AFTER, FADE].map((seconds) => Math.round(seconds * NOISE_RATE)) as [number, number, number, number];
  const whole = new Float32Array(samples.length);
  for (let from = 0; from < samples.length; from += size) {
    const start = Math.max(0, from - before);
    const made = await work(samples.subarray(start, from + size + after));
    for (let at = from; at < Math.min(samples.length, from + size + fade); at++) {
      const sample = made[at - start] ?? 0;
      const share = from === 0 ? 1 : Math.min(1, (at - from) / fade);
      whole[at] = whole[at]! * (1 - share) + sample * share;
    }
  }
  return whole;
}

/** Speech is held for this many frames on each side, so that the ends of words are kept. With more, gaps between words are not reached. */
const HOLD = 3;
/** Below this, nobody is believed to speak. */
const SPEECH_FROM = 0.5;

export function mix(original: Float32Array, { cleaned, speech, size }: Denoised, { strength, pauses }: Cleaning): Float32Array {
  // 1 where somebody speaks, also a little before and after.
  const spoken = Float32Array.from(speech, (_, at) => {
    let most = 0;
    for (let near = Math.max(0, at - HOLD); near <= Math.min(speech.length - 1, at + HOLD); near++) most = Math.max(most, speech[near]!);
    return Math.min(1, most / SPEECH_FROM);
  });
  const gainOf = (frame: number) => 1 - pauses * (1 - (spoken[Math.min(frame, spoken.length - 1)] ?? 1));
  return Float32Array.from(original, (sample, at) => {
    // From one frame to the next without a step, which would be heard as a click.
    const place = at / size - 0.5;
    const frame = Math.max(0, Math.floor(place));
    const part = Math.max(0, Math.min(1, place - frame));
    const gain = gainOf(frame) * (1 - part) + gainOf(frame + 1) * part;
    return (strength * cleaned[at]! + (1 - strength) * sample) * gain;
  });
}

/** The loudness of each 20 ms of a recording with one channel. */
export function levelsOf({ sampleRate, samples }: AudioFrame): number[] {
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
export function evenOut(audio: AudioFrame): AudioFrame {
  const levels = levelsOf(audio);
  const loudest = Math.max(0, ...levels);
  const speech = levels.filter((level) => isSpeech(level, loudest));
  if (speech.length === 0) return audio;
  const level = Math.sqrt(speech.reduce((sum, one) => sum + one ** 2, 0) / speech.length);
  let peak = 0;
  for (const sample of audio.samples) peak = Math.max(peak, Math.abs(sample));
  const gain = Math.min(SPEECH_LEVEL / level, LOUDEST / peak, MOST_GAIN);
  return { ...audio, samples: Int16Array.from(audio.samples, (sample) => Math.round(sample * gain)) };
}
