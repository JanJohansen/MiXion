// The pictures that people send to an agent (DESIGN 14.7). They are files, since the hub refuses
// values above 1 MB, and each conversation has a folder of its own.

import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { MixionError } from "@mixion/core";
import type { Picture } from "./program";

const MOST_PICTURES = 4;
const MOST_BYTES = 1024 * 1024;
/** What we make ourselves. Anything else could be the address of another file. */
const NAME = /^[0-9a-f]{32}\.(jpg|png|webp|gif)$/;
const TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif" };

export class Pictures {
  readonly #folder: string;

  /** Without a folder, none can be kept. */
  constructor(folder: string, conversation: string) {
    this.#folder = folder && join(folder, createHash("sha256").update(conversation).digest("hex").slice(0, 32));
  }

  /** Returns their names. Nothing is saved if one of them cannot be used. */
  save(pictures: readonly { data: string }[]): string[] {
    if (pictures.length === 0) return [];
    if (!this.#folder) throw new MixionError("denied", "Pictures cannot be sent in this conversation");
    if (pictures.length > MOST_PICTURES) throw new MixionError("value_too_large", `At most ${MOST_PICTURES} pictures can be sent at a time`);
    const files = pictures.map(({ data }) => {
      const bytes = Buffer.from(data, "base64");
      if (bytes.length > MOST_BYTES) throw new MixionError("value_too_large", "A picture can have at most 1 MB");
      const ending = endingOf(bytes);
      if (!ending) throw new MixionError("invalid_value", "A picture must be a JPEG, PNG, WebP or GIF");
      return { name: `${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}${ending}`, bytes };
    });
    mkdirSync(this.#folder, { recursive: true });
    for (const { name, bytes } of files) writeFileSync(join(this.#folder, name), bytes);
    return files.map(({ name }) => name);
  }

  read(name: string): Picture | null {
    if (!this.#folder || !NAME.test(name)) return null;
    try {
      return { type: TYPES[extname(name)]!, data: readFileSync(join(this.#folder, name), "base64") };
    } catch {
      return null;
    }
  }

  /** Removes the others. */
  keepOnly(names: readonly string[]): void {
    if (!this.#folder) return;
    if (names.length === 0) return rmSync(this.#folder, { recursive: true, force: true });
    for (const name of this.#saved()) if (!names.includes(name)) rmSync(join(this.#folder, name), { force: true });
  }

  #saved(): string[] {
    try {
      return readdirSync(this.#folder);
    } catch {
      return [];
    }
  }
}

/** What the file is by its first bytes, and not by what somebody says. */
function endingOf(bytes: Buffer): string | null {
  const begins = (...expected: number[]) => expected.every((byte, at) => bytes[at] === byte);
  if (begins(0xff, 0xd8, 0xff)) return ".jpg";
  if (begins(0x89, 0x50, 0x4e, 0x47)) return ".png";
  const text = bytes.subarray(0, 12).toString("latin1");
  if (text.startsWith("GIF8")) return ".gif";
  return text.startsWith("RIFF") && text.slice(8) === "WEBP" ? ".webp" : null;
}
