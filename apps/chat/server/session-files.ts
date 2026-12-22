// The files of one session: its settings, its log and its pictures (DESIGN 14.7). The log can have any
// size, so only the place of each entry is kept in memory.

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, truncateSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { type NewEntry, Pictures, type SessionEntry } from "@mixion/agent";
import { MixionError } from "@mixion/core";

/** What is not in the log. */
export interface SessionAbout {
  title: string;
  agent: string;
  /** As it was called when it was seen last, since it can have been removed. */
  agentName: string;
  startedBy: { client: string; user: string; node: string };
  created: number;
  lastUsed: number;
  keep: boolean;
  keepDays: number | null;
  thinking: string;
  readAloud: "agent" | "always" | "never";
  usage: { input: number; output: number };
  /** The harness that works with it. */
  harness: string;
}

/** An id is a part of a line, and comes from another program. */
const ID = /^[\w-]{1,64}$/;
/** The beginning of a line, as `append` writes it. */
const LINE = /^\{"id":"([\w-]+)","time":(\d+),"turn":"[\w-]+"(,"data":)?/;
const PART = 4 * 1024 * 1024;
const NEW_LINE = 10;

interface Place {
  id: string;
  time: number;
  at: number;
  length: number;
  /** It is not only for the harness. */
  isShown: boolean;
}

interface Period {
  from?: number | undefined;
  to?: number | undefined;
  last?: number | undefined;
  isShown?: boolean;
}

export class SessionFiles {
  readonly file: string;
  readonly pictures: Pictures;
  #places: Place[] | null = null;
  #ids = new Set<string>();
  #size = 0;

  constructor(readonly folder: string) {
    this.file = join(folder, "entries.jsonl");
    this.pictures = new Pictures(join(folder, "pictures"));
  }

  // --- The settings ---

  readAbout(): SessionAbout | null {
    try {
      return JSON.parse(readFileSync(join(this.folder, "session.json"), "utf8"));
    } catch {
      return null;
    }
  }

  saveAbout(about: SessionAbout): void {
    mkdirSync(this.folder, { recursive: true });
    const file = join(this.folder, "session.json");
    // Never leaves half a file behind.
    writeFileSync(`${file}.new`, `${JSON.stringify(about, null, 2)}\n`);
    renameSync(`${file}.new`, file);
  }

  // --- The log ---

  /** Returns the entries that were new, with their times. One that is there already was sent again. */
  append(entries: readonly NewEntry[], now: number): SessionEntry[] {
    const places = this.#load();
    for (const { id, turn } of entries) {
      if (!ID.test(id) || !ID.test(turn)) throw new MixionError("invalid_value", "An entry needs an `id` and a `turn`, with only letters, digits, _ and -");
    }
    let time = places.at(-1)?.time ?? 0;
    const added: SessionEntry[] = [];
    const lines: Buffer[] = [];
    const found: Place[] = [];
    let at = this.#size;
    for (const { id, turn, time: _, ...rest } of entries as readonly (NewEntry & { time?: number })[]) {
      if (this.#ids.has(id) || found.some((place) => place.id === id)) continue;
      time = Math.max(now, time + 1);
      const entry = { ...rest, id, time, turn } as SessionEntry;
      // The first two are in front, so that they can be found without reading the rest.
      const line = Buffer.from(`${JSON.stringify({ id, time, turn, ...rest })}\n`);
      found.push({ id, time, at, length: line.length, isShown: !("data" in rest) });
      at += line.length;
      lines.push(line);
      added.push(entry);
    }
    if (added.length === 0) return [];
    mkdirSync(this.folder, { recursive: true });
    const file = openSync(this.file, "a");
    try {
      const all = Buffer.concat(lines);
      for (let done = 0; done < all.length; ) done += writeSync(file, all, done);
    } catch (error) {
      // Half a line must not be in front of the next one.
      truncateSync(this.file, this.#size);
      throw error;
    } finally {
      closeSync(file);
    }
    this.#size = at;
    for (const place of found) this.#ids.add(place.id);
    places.push(...found);
    return added;
  }

  /** Oldest first. With `last`, only that many from the end, and with `isShown` not those for one harness type. */
  read({ from = -Infinity, to = Infinity, last, isShown = false }: Period = {}): SessionEntry[] {
    const places = this.#load().filter((place) => place.time >= from && place.time < to && (!isShown || place.isShown));
    return this.#entriesAt(last === undefined ? places : last > 0 ? places.slice(-last) : []);
  }

  get(id: string): SessionEntry | null {
    const place = this.#load().find((place) => place.id === id);
    return place ? (this.#entriesAt([place])[0] ?? null) : null;
  }

  get isEmpty(): boolean {
    return this.#load().length === 0;
  }

  remove(): void {
    this.#places = [];
    rmSync(this.folder, { recursive: true, force: true });
  }

  #entriesAt(places: readonly Place[]): SessionEntry[] {
    if (places.length === 0) return [];
    const file = openSync(this.file, "r");
    try {
      return places.flatMap(({ at, length }) => asEntry(readBytes(file, at, length)) ?? []);
    } finally {
      closeSync(file);
    }
  }

  /** Finds the place of each entry, once. */
  #load(): Place[] {
    if (this.#places) return this.#places;
    const places: Place[] = [];
    this.#places = places;
    if (!existsSync(this.file)) return places;
    const size = statSync(this.file).size;
    const file = openSync(this.file, "r");
    let rest = Buffer.alloc(0);
    let at = 0;
    try {
      for (let read = 0; read < size; ) {
        const bytes = readBytes(file, read, Math.min(PART, size - read));
        if (bytes.length === 0) break;
        read += bytes.length;
        const all = rest.length > 0 ? Buffer.concat([rest, bytes]) : bytes;
        let begin = 0;
        for (let end = all.indexOf(NEW_LINE); end >= 0; end = all.indexOf(NEW_LINE, begin)) {
          const length = end + 1 - begin;
          const [, id, time, data] = LINE.exec(all.toString("latin1", begin, Math.min(end, begin + 250))) ?? [];
          // Somebody can have changed the file. A line that is not an entry is left where it is.
          if (id && !this.#ids.has(id)) {
            places.push({ id, time: Number(time), at, length, isShown: !data });
            this.#ids.add(id);
          }
          at += length;
          begin = end + 1;
        }
        rest = Buffer.from(all.subarray(begin));
      }
    } finally {
      closeSync(file);
    }
    this.#size = at;
    if (rest.length === 0) return places;
    // Somebody has changed the file, or the machine lost its power in the middle of a line.
    const entry = asEntry(rest);
    truncateSync(this.file, at);
    if (entry && !this.#ids.has(entry.id)) this.append([entry], entry.time);
    return places;
  }
}

/** Null if somebody has changed the line, so that it is no entry any more. */
function asEntry(line: Buffer): SessionEntry | null {
  try {
    const entry = JSON.parse(line.toString("utf8"));
    return typeof entry?.id === "string" && typeof entry.turn === "string" ? entry : null;
  } catch {
    return null;
  }
}

function readBytes(file: number, at: number, length: number): Buffer {
  const bytes = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const count = readSync(file, bytes, done, length - done, at + done);
    if (count === 0) break;
    done += count;
  }
  return bytes.subarray(0, done);
}
