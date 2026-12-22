// Samples for voices: from the microphone or a file, and a part of them.

import type { AudioFrame } from "@mixion/core";
import { readWav, writeWav } from "@mixion/speech/wav";
import { apart, openMicrophone } from "@mixion/ui/audio";
import { type Cleaning, type Denoised, evenOut, inParts, isSpeech, levelsOf, mix, NOISE_RATE, removeNoise } from "./clean";

/** What the models use, so more would only take space. */
const RATE = 24_000;
export const SHORTEST = 3;
export const LONGEST = 12;
/** For a model, in seconds. It takes about 0.7 times as long. */
const LONGEST_TO_CLEAN = 60;

/** A sample before it is cleaned, which can be done in different ways. */
export interface Sample {
  /** With the rate of RNNoise. */
  original: Float32Array;
  /** What RNNoise made. */
  denoised: Denoised;
}

/** What a model made of the same sample. */
export interface Better {
  by: string;
  cleaned: Float32Array;
}

export interface Recording {
  stop(): Promise<Sample>;
}

export async function record(onSeconds: (seconds: number) => void, onLost: () => void): Promise<Recording> {
  const frames: AudioFrame[] = [];
  let count = 0;
  const microphone = await openMicrophone((audio) => {
    frames.push(audio);
    count += audio.samples.length / audio.channels / audio.sampleRate;
    onSeconds(count);
  }, onLost);
  return {
    async stop() {
      microphone.stop();
      const first = frames[0];
      if (!first) throw new Error("The microphone gave no audio");
      const { sampleRate, channels } = first;
      const samples = new Int16Array(frames.reduce((sum, frame) => sum + frame.samples.length, 0));
      let at = 0;
      for (const frame of frames) {
        samples.set(frame.samples, at);
        at += frame.samples.length;
      }
      const parts = apart(samples, channels);
      const buffer = new AudioBuffer({ length: parts[0]!.length, numberOfChannels: channels, sampleRate });
      for (const [channel, part] of parts.entries()) buffer.copyToChannel(part, channel);
      return convert(buffer);
    },
  };
}

/** Any kind of file that the browser can play. */
export async function readFile(file: File): Promise<Sample> {
  const context = new OfflineAudioContext(1, 1, RATE);
  let buffer: AudioBuffer;
  try {
    buffer = await context.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error(`The browser cannot read audio from ${file.name}`);
  }
  return convert(buffer);
}

async function convert(buffer: AudioBuffer): Promise<Sample> {
  const original = await render(buffer, NOISE_RATE);
  return { original, denoised: await removeNoise(original) };
}

/** Removes the noise with a model, which `ask` gives a WAV file in base64. */
export async function cleanBetter({ original }: Sample, ask: (wav: string) => Promise<{ wav: string; by: string }>): Promise<Better> {
  if (original.length / NOISE_RATE > LONGEST_TO_CLEAN) throw new Error(`The recording is longer than ${LONGEST_TO_CLEAN} seconds`);
  let by = "";
  const cleaned = await inParts(original, async (part) => {
    const answer = await ask(toBase64(writeWav({ sampleRate: NOISE_RATE, channels: 1, samples: toWhole(part) })));
    by = answer.by;
    const { sampleRate, samples } = readWav(Uint8Array.from(atob(answer.wav), (letter) => letter.charCodeAt(0)));
    const data = Float32Array.from(samples, (sample) => sample / 32_768);
    return sampleRate === NOISE_RATE ? data : render(bufferOf(data, sampleRate), NOISE_RATE);
  });
  return { by, cleaned };
}

/** One channel, with the rate that the models use, the level of speech evened out. */
export async function clean({ original, denoised }: Sample, better: Better | null, cleaning: Cleaning): Promise<AudioFrame> {
  // Only RNNoise tells where somebody speaks.
  const samples = mix(original, better ? { ...denoised, cleaned: better.cleaned } : denoised, cleaning);
  return evenOut({ sampleRate: RATE, channels: 1, samples: toWhole(await render(bufferOf(samples, NOISE_RATE), RATE)) });
}

const toWhole = (data: Float32Array) => Int16Array.from(data, (sample) => Math.round(Math.max(-1, Math.min(1, sample)) * 32_767));
function bufferOf(samples: Float32Array, sampleRate: number): AudioBuffer {
  const buffer = new AudioBuffer({ length: Math.max(1, samples.length), numberOfChannels: 1, sampleRate });
  buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
  return buffer;
}

async function render(buffer: AudioBuffer, rate: number): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, Math.max(1, Math.ceil(buffer.duration * rate)), rate);
  const source = new AudioBufferSourceNode(context, { buffer });
  source.connect(context.destination);
  source.start();
  return (await context.startRendering()).getChannelData(0);
}

/** From and to are in seconds. */
export function cut({ sampleRate, channels, samples }: AudioFrame, from: number, to: number): AudioFrame {
  const at = (seconds: number) => Math.round(seconds * sampleRate) * channels;
  return { sampleRate, channels, samples: samples.slice(at(from), at(to)) };
}

/** Where somebody speaks in a recording with one channel, with a little around it. */
export function trim(audio: AudioFrame): { from: number; to: number } {
  const { sampleRate, samples } = audio;
  const levels = levelsOf(audio);
  const most = Math.max(0, ...levels);
  const spoken = (level: number) => isSpeech(level, most);
  const all = Math.floor((samples.length / sampleRate) * 10) / 10;
  const first = levels.findIndex(spoken);
  if (first < 0) return { from: 0, to: all };
  const round = (seconds: number) => Math.round(seconds * 10) / 10;
  return {
    from: round(Math.max(0, first / 50 - 0.15)),
    to: Math.min(all, round((levels.findLastIndex(spoken) + 1) / 50 + 0.25)),
  };
}

/** A sample that ends in the middle of a sentence puts its last word into everything that is said. */
export function adviceOn(text: string, seconds: number): string {
  if (seconds < SHORTEST) return `It is too short. ${SHORTEST} to ${LONGEST} seconds are needed, and 5 to 10 are best.`;
  if (seconds > LONGEST) return `It is too long. Choose a part of at most ${LONGEST} seconds, with whole sentences.`;
  if (text.trim() && !/[.!?…]["'”’)]*$/.test(text.trim())) {
    return "The text does not end with a full stop. If the sample stops in the middle of a sentence, its last word can come into everything that is said.";
  }
  return "";
}

export function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return btoa(text);
}
