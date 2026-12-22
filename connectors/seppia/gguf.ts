// Reads what a .gguf file tells about its model. It is at the start of the file, before the
// model itself: https://github.com/ggml-org/ggml/blob/master/docs/gguf.md

import { closeSync, openSync, readSync } from "node:fs";

export interface ModelFile {
  /** What kind of model it is, such as "qwen4exp". */
  architecture: string;
  /** The longest conversation, in tokens. */
  context: number;
}

const CHUNK = 1 << 20;
/** More than any real file has before what is needed here. */
const MOST = 64 * CHUNK;
const STRING = 8;
const LIST = 9;
/** How many bytes each type of number has. */
const SIZES: Record<number, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };

/** Null if it is not a model that can have a conversation, such as one that only reads pictures. */
export function readModelFile(path: string): ModelFile | null {
  const file = openSync(path, "r");
  let buffer = Buffer.alloc(0);
  let at = 0;

  /** Moves past some bytes, and returns where they begin. It replaces `buffer`, so call it first. */
  function take(length: number): number {
    const end = at + length;
    if (end > MOST) throw new Error("too much before the model");
    while (buffer.length < end) {
      const chunk = Buffer.alloc(CHUNK);
      const count = readSync(file, chunk, 0, CHUNK, buffer.length);
      if (count === 0) throw new Error("the file ends too early");
      buffer = Buffer.concat([buffer, chunk.subarray(0, count)]);
    }
    const start = at;
    at = end;
    return start;
  }
  const int = () => {
    const start = take(4);
    return buffer.readUInt32LE(start);
  };
  const long = () => {
    const start = take(8);
    return Number(buffer.readBigUInt64LE(start));
  };
  const string = () => {
    const length = long();
    const start = take(length);
    return buffer.toString("utf8", start, start + length);
  };
  /** Only texts and whole numbers are needed. The others are passed over. */
  function value(type: number): string | number | null {
    if (type === STRING) return string();
    if (type === LIST) {
      const items = int();
      const count = long();
      if (items === STRING || items === LIST) for (let i = 0; i < count; i++) value(items);
      else take(count * sizeOf(items));
      return null;
    }
    const start = take(sizeOf(type));
    if (type === 4) return buffer.readUInt32LE(start);
    return type === 10 ? Number(buffer.readBigUInt64LE(start)) : null;
  }

  try {
    take(4);
    if (buffer.toString("latin1", 0, 4) !== "GGUF") return null;
    int(); // The version of the format.
    long(); // How many tensors there are.
    const count = long();
    let architecture = "";
    for (let i = 0; i < count; i++) {
      const name = string();
      const found = value(int());
      if (name === "general.architecture") architecture = String(found);
      if (name === "general.type" && found !== "model") return null;
      if (architecture && name === `${architecture}.context_length`) return { architecture, context: Number(found) };
    }
    return null;
  } catch {
    return null; // It is still being downloaded, or is something else.
  } finally {
    closeSync(file);
  }
}

function sizeOf(type: number): number {
  const size = SIZES[type];
  if (!size) throw new Error(`unknown type ${type}`);
  return size;
}
