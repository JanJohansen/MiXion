// Samples for voices: from the microphone or a file, and a part of them.

import type { Sound } from "@mixion/core";
import { apart, openMicrophone } from "@mixion/ui/sound";

/** What the models use, so more would only take space. */
const RATE = 24_000;
export const SHORTEST = 3;
export const LONGEST = 12;

export interface Recording {
  stop(): Promise<Sound>;
}

export async function record(onSeconds: (seconds: number) => void, onLost: () => void): Promise<Recording> {
  const pieces: Sound[] = [];
  let count = 0;
  const microphone = await openMicrophone((sound) => {
    pieces.push(sound);
    count += sound.samples.length / sound.channels / sound.sampleRate;
    onSeconds(count);
  }, onLost);
  return {
    async stop() {
      microphone.stop();
      const first = pieces[0];
      if (!first) throw new Error("The microphone gave no sound");
      const { sampleRate, channels } = first;
      const samples = new Int16Array(pieces.reduce((sum, piece) => sum + piece.samples.length, 0));
      let at = 0;
      for (const piece of pieces) {
        samples.set(piece.samples, at);
        at += piece.samples.length;
      }
      const parts = apart(samples, channels);
      const buffer = new AudioBuffer({ length: parts[0]!.length, numberOfChannels: channels, sampleRate });
      for (const [channel, part] of parts.entries()) buffer.copyToChannel(part, channel);
      return convert(buffer);
    },
  };
}

/** Any kind of file that the browser can play. */
export async function readFile(file: File): Promise<Sound> {
  const context = new OfflineAudioContext(1, 1, RATE);
  let buffer: AudioBuffer;
  try {
    buffer = await context.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error(`The browser cannot read sound from ${file.name}`);
  }
  return convert(buffer);
}

/** One channel, with the rate that the models use. */
async function convert(buffer: AudioBuffer): Promise<Sound> {
  const context = new OfflineAudioContext(1, Math.max(1, Math.ceil(buffer.duration * RATE)), RATE);
  const source = new AudioBufferSourceNode(context, { buffer });
  source.connect(context.destination);
  source.start();
  const data = (await context.startRendering()).getChannelData(0);
  return { sampleRate: RATE, channels: 1, samples: Int16Array.from(data, (sample) => Math.max(-1, Math.min(1, sample)) * 32_767) };
}

/** From and to are in seconds. */
export function cut({ sampleRate, channels, samples }: Sound, from: number, to: number): Sound {
  const at = (seconds: number) => Math.round(seconds * sampleRate) * channels;
  return { sampleRate, channels, samples: samples.slice(at(from), at(to)) };
}

/** Where somebody speaks in a sound with one channel, with a little around it. */
export function trim({ sampleRate, samples }: Sound): { from: number; to: number } {
  const size = Math.round(sampleRate / 50);
  const levels: number[] = [];
  let most = 0;
  for (let at = 0; at + size <= samples.length; at += size) {
    let sum = 0;
    for (let index = at; index < at + size; index++) sum += samples[index]! ** 2;
    const level = Math.sqrt(sum / size);
    levels.push(level);
    most = Math.max(most, level);
  }
  const isSpeech = (level: number) => level > most / 20;
  const all = Math.floor((samples.length / sampleRate) * 10) / 10;
  const first = levels.findIndex(isSpeech);
  if (first < 0) return { from: 0, to: all };
  const round = (seconds: number) => Math.round(seconds * 10) / 10;
  return {
    from: round(Math.max(0, first / 50 - 0.15)),
    to: Math.min(all, round((levels.findLastIndex(isSpeech) + 1) / 50 + 0.25)),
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
