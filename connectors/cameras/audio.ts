// Makes samples of 16 bits from the audio of a camera (DESIGN 14.15), so that flows and audio models can
// use it. AAC is decoded with FAAD2, which has the licence GPL-2.0, and G.711 here.

import type { AudioFrame } from "@mixion/core";
import type { Packet, Track } from "./rtsp";

export interface AudioDecoder {
  add(packet: Packet): void;
  stop(): void;
}

/** With a `problem` instead, if the audio cannot be understood. */
export async function audioDecoderFor(track: Track, onAudio: (frame: AudioFrame) => void): Promise<AudioDecoder | { problem: string }> {
  if (track.codec === "PCMA" || track.codec === "PCMU") {
    const table = track.codec === "PCMA" ? A_LAW : MU_LAW;
    return {
      add: ({ payload }) =>
        onAudio({ sampleRate: track.clockRate, channels: track.channels, samples: Int16Array.from(payload, (byte) => table[byte]!) }),
      stop: () => {},
    };
  }
  if (track.codec === "MPEG4-GENERIC" && /^aac-hbr$/i.test(track.fmtp.mode ?? "")) return await aacDecoder(track, onAudio);
  return { problem: `Its audio is ${track.codec || "of a kind"} that cannot be understood yet, so only the pictures come` };
}

const SAMPLE_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** What the camera tells in `config`, which the decoder needs in front of each frame. */
export function configOf(hex: string): { profile: number; rateIndex: number; channels: number } {
  const bytes = Buffer.from(hex, "hex");
  if (bytes.length < 2) throw new Error("The audio has no config");
  const bits = (bytes[0]! << 8) | bytes[1]!;
  const profile = bits >> 11;
  const rateIndex = (bits >> 7) & 0x0f;
  const channels = (bits >> 3) & 0x0f;
  if (rateIndex >= SAMPLE_RATES.length || profile === 0 || profile > 4) throw new Error(`The audio has a config that is not known (${hex})`);
  return { profile, rateIndex, channels };
}

/** The header of 7 bytes that a stream of AAC has before each frame (ADTS). */
export function adtsHeader({ profile, rateIndex, channels }: ReturnType<typeof configOf>, size: number): Uint8Array {
  const length = size + 7;
  return Uint8Array.of(
    0xff,
    0xf1,
    ((profile - 1) << 6) | (rateIndex << 2) | (channels >> 2),
    ((channels & 3) << 6) | (length >> 11),
    (length >> 3) & 0xff,
    ((length & 7) << 5) | 0x1f,
    0xfc,
  );
}

/** The frames of AAC in one RTP packet, after their headers (RFC 3640). */
export function framesOf(payload: Uint8Array, sizeLength: number, indexLength: number, indexDeltaLength: number): Uint8Array[] {
  if (payload.length < 2) return [];
  const headerBits = (payload[0]! << 8) | payload[1]!;
  const headerBytes = Math.ceil(headerBits / 8);
  let bit = 0;
  const read = (count: number) => {
    let value = 0;
    for (let index = 0; index < count; index++, bit++) value = (value << 1) | ((payload[2 + (bit >> 3)]! >> (7 - (bit & 7))) & 1);
    return value;
  };
  const sizes: number[] = [];
  while (bit + sizeLength <= headerBits) {
    sizes.push(read(sizeLength));
    read(sizes.length === 1 ? indexLength : indexDeltaLength);
  }
  const frames: Uint8Array[] = [];
  let at = 2 + headerBytes;
  for (const size of sizes) {
    // A frame in several packets is not used by cameras, which send short frames.
    if (at + size > payload.length) break;
    frames.push(payload.subarray(at, at + size));
    at += size;
  }
  return frames;
}

async function aacDecoder(track: Track, onAudio: (frame: AudioFrame) => void): Promise<AudioDecoder | { problem: string }> {
  let config: ReturnType<typeof configOf>;
  try {
    config = configOf(track.fmtp.config ?? "");
  } catch (error) {
    return { problem: (error as Error).message };
  }
  const sizeLength = Number(track.fmtp.sizelength ?? 13);
  const indexLength = Number(track.fmtp.indexlength ?? 3);
  const indexDeltaLength = Number(track.fmtp.indexdeltalength ?? 3);
  const { decoder } = await import("@audio/aac-decode");
  const faad = await decoder();
  let isStopped = false;
  return {
    add({ payload }) {
      if (isStopped) return;
      for (const frame of framesOf(payload, sizeLength, indexLength, indexDeltaLength)) {
        const framed = new Uint8Array(7 + frame.length);
        framed.set(adtsHeader(config, frame.length));
        framed.set(frame, 7);
        let decoded: { channelData: Float32Array[]; sampleRate: number };
        try {
          decoded = faad.decode(framed);
        } catch {
          // A damaged frame. The next one comes in less than 0.1 seconds.
          continue;
        }
        const { channelData, sampleRate } = decoded;
        if (channelData.length === 0 || channelData[0]!.length === 0) continue;
        // FAAD2 doubles the rate of low rates, in case they have SBR, which cameras do not use.
        const step = sampleRate === 2 * SAMPLE_RATES[config.rateIndex]! ? 2 : 1;
        const channels = channelData.length;
        const length = Math.floor(channelData[0]!.length / step);
        const samples = new Int16Array(length * channels);
        for (let channel = 0; channel < channels; channel++) {
          const data = channelData[channel]!;
          for (let index = 0; index < length; index++) {
            const value = step === 2 ? (data[2 * index]! + data[2 * index + 1]!) / 2 : data[index]!;
            samples[index * channels + channel] = Math.round(Math.max(-1, Math.min(1, value)) * 32_767);
          }
        }
        onAudio({ sampleRate: sampleRate / step, channels, samples });
      }
    },
    stop() {
      if (isStopped) return;
      isStopped = true;
      faad.free();
    },
  };
}

/** G.711, as in its standard. */
const A_LAW = Int16Array.from({ length: 256 }, (_, byte) => {
  const value = byte ^ 0x55;
  const exponent = (value >> 4) & 7;
  const mantissa = value & 0x0f;
  const magnitude = exponent === 0 ? (mantissa << 4) + 8 : ((mantissa << 4) + 0x108) << (exponent - 1);
  return value & 0x80 ? magnitude : -magnitude;
});

const MU_LAW = Int16Array.from({ length: 256 }, (_, byte) => {
  const value = ~byte & 0xff;
  const exponent = (value >> 4) & 7;
  const magnitude = (((value & 0x0f) << 3) + 0x84) << exponent;
  return value & 0x80 ? 0x84 - magnitude : magnitude - 0x84;
});
