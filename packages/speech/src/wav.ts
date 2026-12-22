// WAV files, which programs in any language can read. Only samples of 16 bits.

import { MixionError, type AudioFrame } from "@mixion/core";

const HEADER_BYTES = 44;
const PCM = 1;
/** Says that the real format comes later in the same part, as for more than two channels. */
const EXTENSIBLE = 0xfffe;

export function writeWav({ sampleRate, channels, samples }: AudioFrame): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(HEADER_BYTES + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, letters: string) => bytes.set(new TextEncoder().encode(letters), at);
  text(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, PCM, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index++) view.setInt16(HEADER_BYTES + index * 2, samples[index]!, true);
  return bytes;
}

export function readWav(bytes: Uint8Array): AudioFrame {
  const fail = (message: string) => new MixionError("invalid_value", message);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const textAt = (at: number) => new TextDecoder("latin1").decode(bytes.subarray(at, at + 4));
  if (bytes.length < 12 || textAt(0) !== "RIFF" || textAt(8) !== "WAVE") throw fail("It is not a WAV file");
  let format: Pick<AudioFrame, "sampleRate" | "channels"> | null = null;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const [name, size, from] = [textAt(at), view.getUint32(at + 4, true), at + 8];
    if (name === "fmt ") {
      if (size < 16 || from + size > bytes.length) throw fail("The WAV file is damaged");
      const kind = view.getUint16(from, true);
      const real = kind === EXTENSIBLE && size >= 26 ? view.getUint16(from + 24, true) : kind;
      if (real !== PCM || view.getUint16(from + 14, true) !== 16) throw fail("The WAV file must have samples of 16 bits");
      format = { channels: view.getUint16(from + 2, true), sampleRate: view.getUint32(from + 4, true) };
      if (!format.channels || !format.sampleRate) throw fail("The WAV file is damaged");
    }
    if (name === "data") {
      if (!format) throw fail("The WAV file is damaged");
      // Programs that do not know the length yet write a too large one.
      const frames = Math.floor(Math.min(size, bytes.length - from) / 2 / format.channels);
      const samples = new Int16Array(frames * format.channels);
      for (let index = 0; index < samples.length; index++) samples[index] = view.getInt16(from + index * 2, true);
      return { ...format, samples };
    }
    at = from + size + (size % 2);
  }
  throw fail("The WAV file has no audio");
}

/** The average of all channels. */
export function mono({ sampleRate, channels, samples }: AudioFrame): AudioFrame {
  if (channels === 1) return { sampleRate, channels, samples };
  const mixed = new Int16Array(samples.length / channels);
  for (let frame = 0; frame < mixed.length; frame++) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel++) sum += samples[frame * channels + channel]!;
    mixed[frame] = Math.round(sum / channels);
  }
  return { sampleRate, channels: 1, samples: mixed };
}

export const secondsOf = ({ sampleRate, channels, samples }: AudioFrame) => samples.length / channels / sampleRate;
