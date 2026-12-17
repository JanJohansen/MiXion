// The data of a piece of video (DESIGN 13.3). Each piece tells its own format, so a source can
// change it at any time.

import { MixionError } from "./errors";

const HEADER_BYTES = 4;
/** H.264 gets the next number. */
const FORMATS = ["jpeg"] as const;

export interface Picture {
  /** A JPEG is a whole picture, which does not need the ones before. */
  format: (typeof FORMATS)[number];
  /** With its size in it. */
  data: Uint8Array;
}

export function writePicture({ format, data }: Picture): Uint8Array {
  const number = FORMATS.indexOf(format) + 1;
  if (number === 0) throw new MixionError("not_implemented", `The format ${format} of video is not supported`);
  if (data.length === 0) throw new MixionError("invalid_value", "The picture is empty");
  const bytes = new Uint8Array(HEADER_BYTES + data.length);
  bytes[0] = number;
  bytes.set(data, HEADER_BYTES);
  return bytes;
}

/** The data is a part of `bytes`, and not a copy. */
export function readPicture(bytes: Uint8Array): Picture {
  if (bytes.length <= HEADER_BYTES) throw new MixionError("invalid_value", "The picture is too short");
  const format = FORMATS[bytes[0]! - 1];
  if (!format) throw new MixionError("not_implemented", `Format ${bytes[0]} of video is not supported`);
  return { format, data: bytes.subarray(HEADER_BYTES) };
}
