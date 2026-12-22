// The data of an audio frame (DESIGN 13.3). Each frame tells its own format, so somebody can
// begin to listen at any time, and the source can change it at any time.

import { MixionError } from "./errors";

/** Samples of 16 bits. Other formats, such as Opus, get numbers of their own. */
const PCM_16 = 1;
const HEADER_BYTES = 8;

export interface AudioFrame {
  /** In samples per second, for each channel. */
  sampleRate: number;
  /** In the order of WAV files: left, right, centre, low, left and right behind, left and right at the side. */
  channels: number;
  /** One for each channel, then the next for each. It can be empty, such as where a sentence ends. */
  samples: Int16Array;
}

const invalid = (message: string) => new MixionError("invalid_value", message);

function check({ sampleRate, channels }: Pick<AudioFrame, "sampleRate" | "channels">, samples: number): void {
  if (!Number.isInteger(channels) || channels < 1 || channels > 255) throw invalid("Audio has 1 to 255 channels");
  if (!Number.isInteger(sampleRate) || sampleRate < 1000 || sampleRate > 768_000) {
    throw invalid("Audio has 1,000 to 768,000 samples per second");
  }
  if (!Number.isInteger(samples / channels)) throw invalid("Each channel must have the same number of samples");
}

/** Little-endian, like all numbers in frames. */
export function writeAudioFrame({ sampleRate, channels, samples }: AudioFrame): Uint8Array {
  check({ sampleRate, channels }, samples.length);
  const bytes = new Uint8Array(HEADER_BYTES + samples.length * 2);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, PCM_16);
  view.setUint8(1, channels);
  view.setUint32(4, sampleRate, true);
  for (let index = 0; index < samples.length; index++) view.setInt16(HEADER_BYTES + index * 2, samples[index]!, true);
  return bytes;
}

export function readAudioFrame(bytes: Uint8Array): AudioFrame {
  if (bytes.length < HEADER_BYTES) throw invalid("The audio is too short");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== PCM_16) {
    throw new MixionError("not_implemented", `Format ${view.getUint8(0)} of audio is not supported`);
  }
  const about = { channels: view.getUint8(1), sampleRate: view.getUint32(4, true) };
  const count = (bytes.length - HEADER_BYTES) / 2;
  check(about, count);
  const samples = new Int16Array(count);
  for (let index = 0; index < count; index++) samples[index] = view.getInt16(HEADER_BYTES + index * 2, true);
  return { ...about, samples };
}
