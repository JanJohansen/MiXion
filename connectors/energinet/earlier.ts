// What has been read from Energi Data Service, kept for those who ask what happened earlier. It
// refuses to tell about the same kind of data twice in a minute, so it is asked as little as possible.

import type { Period } from "@mixion/sdk";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** How far back somebody can look. */
const EARLIEST = 7 * 24 * HOUR;
/** The newest value before a time is not older than this, unless data is missing. */
const BEFORE = 30 * MINUTE;
/** What the first question covers, so that a graph of a day needs no other. */
const FIRST = 26 * HOUR;

export class Earlier<T extends { time: number; area?: string }> {
  readonly #rows = new Map<string, T>();
  /** Everything from this time on has been read. */
  #from = Infinity;
  #reading: { from: number; done: Promise<void> } | null = null;
  /** The regular reading has been tried, so that nobody else asks at the same time. */
  readonly #started: Promise<void>;
  start!: () => void;

  constructor(
    readonly now: () => number,
    readonly read: (from: number, to: number) => Promise<T[]>,
  ) {
    this.#started = new Promise((resolve) => (this.start = resolve));
  }

  /** Where the next regular question begins, so that there are no holes after a lost connection. */
  nextFrom(leastMs: number): number {
    const times = [...this.#rows.values()].map(({ time }) => time).filter((time) => time <= this.now());
    const newest = times.reduce((latest, time) => Math.max(latest, time), -Infinity);
    const start = newest === -Infinity ? this.now() - FIRST : Math.min(newest, this.now() - leastMs);
    return Math.max(start, this.now() - EARLIEST);
  }

  /** Adds everything that there is from a time on. */
  add(rows: readonly T[], from: number): void {
    for (const row of rows) this.#rows.set(`${row.time} ${row.area ?? ""}`, row);
    const earliest = this.now() - EARLIEST - 2 * BEFORE;
    for (const [key, { time }] of this.#rows) if (time < earliest) this.#rows.delete(key);
    this.#from = Math.max(earliest, Math.min(this.#from, from));
  }

  /** Oldest first, also with what was before the period. */
  async get({ from, to, last }: Period): Promise<T[]> {
    await this.#started;
    const end = Math.min(to, this.now());
    const start = Math.max(this.now() - EARLIEST, from ?? end - (last === 1 ? 0 : 24 * HOUR)) - BEFORE;
    if (start < this.#from) {
      if (!this.#reading || start < this.#reading.from) this.#reading = this.#readFrom(start);
      await this.#reading.done;
    }
    return [...this.#rows.values()].filter(({ time }) => time < end).sort((a, b) => a.time - b.time);
  }

  /** Several lines in a graph ask for the same at once. */
  #readFrom(from: number): { from: number; done: Promise<void> } {
    // With a margin, for those who ask for what was true when the same period began.
    const start = from - BEFORE;
    const done = this.read(start, Math.min(this.now(), this.#from)).then((rows) => this.add(rows, start));
    const reading = { from: start, done };
    const finish = () => void (this.#reading === reading && (this.#reading = null));
    done.then(finish, finish);
    return reading;
  }
}
