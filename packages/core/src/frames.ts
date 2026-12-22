// The binary format of a frame, which carries one value of a stream (DESIGN 13.3). Numbers are little-endian.

import { MixionError } from "./errors";

const VERSION = 1;
const HEADER_BYTES = 20;
/** A picture from a camera fits, and a film comes in many frames. */
export const MAX_FRAME_BYTES = 4 * 1024 * 1024;
const START = 1;
const END = 2;

export interface FrameHeader {
  /** Given by the hub. The same bytes go to everybody who receives the stream. */
  channel: number;
  /** Counts the frames of a stream, so a hole tells that some were left out. */
  seq: number;
  /** When it was made, in the time of the hub. */
  time: number;
  /** Something begins here, such as an answer, or a picture that does not need the ones before. */
  start: boolean;
  /** What began is complete. The stream goes on. */
  end: boolean;
}

export function writeFrame({ channel, seq, time, start, end }: FrameHeader, data: Uint8Array): Uint8Array {
  if (data.length > MAX_FRAME_BYTES - HEADER_BYTES) {
    throw new MixionError("value_too_large", `A frame may have ${MAX_FRAME_BYTES} bytes, and this has ${data.length}`);
  }
  const frame = new Uint8Array(HEADER_BYTES + data.length);
  const view = new DataView(frame.buffer);
  view.setUint8(0, VERSION);
  view.setUint8(1, (start ? START : 0) | (end ? END : 0));
  view.setUint32(4, channel, true);
  view.setUint32(8, seq, true);
  view.setBigUint64(12, BigInt(Math.max(0, Math.round(time))), true);
  frame.set(data, HEADER_BYTES);
  return frame;
}

/** The data is a part of `frame`, and not a copy. */
export function readFrame(frame: Uint8Array): FrameHeader & { data: Uint8Array } {
  if (frame.length < HEADER_BYTES) throw new MixionError("invalid_value", "The frame is too short");
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  if (view.getUint8(0) !== VERSION) {
    throw new MixionError("not_implemented", `Version ${view.getUint8(0)} of frames is not supported`);
  }
  const flags = view.getUint8(1);
  return {
    channel: view.getUint32(4, true),
    seq: view.getUint32(8, true),
    time: Number(view.getBigUint64(12, true)),
    start: (flags & START) !== 0,
    end: (flags & END) !== 0,
    data: frame.subarray(HEADER_BYTES),
  };
}
