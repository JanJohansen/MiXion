// The history that a program has for its own ports, and how that of any port is read (DESIGN 6.4).

import type { Entry, Gap, HistoryPage, HistoryQuery, Json } from "@mixion/core";

/** In characters, as JSON. The hub refuses a message above 1 MB, and a character can take 3 bytes. */
const PAGE_TEXT = 300_000;

/** How many of the first items one page can have. It has at least one, however long that is. */
function pageLength(items: readonly unknown[], pageSize: number): number {
  let size = 0;
  for (let count = 0; count < Math.min(items.length, pageSize); count++) {
    size += JSON.stringify(items[count]).length;
    if (count > 0 && size > PAGE_TEXT) return count;
  }
  return Math.min(items.length, pageSize);
}

/** A page of entries from one run, oldest first. */
export function readEntries(
  all: readonly Entry[],
  { last, from = -Infinity, to = Infinity, cursor }: HistoryQuery,
  pageSize = 500,
): HistoryPage {
  let entries = all.filter(({ time }) => time >= from && time < to);
  if (cursor) entries = entries.filter((entry) => entry.seq >= Number(cursor));
  else if (last !== undefined) entries = last > 0 ? entries.slice(-last) : [];
  const length = pageLength(entries, pageSize);
  const next = entries[length];
  return { entries: entries.slice(0, length), next: next ? String(next.seq) : "" };
}

// --- What an owner can find out ---

/** What a port was at a time, or a period in which nobody knows that. */
export type Moment = { time: number; value: Json } | Gap;

export interface Period {
  /** Without it, the owner chooses how far back it looks. */
  from?: number;
  /** The first millisecond after the period. */
  to: number;
  /** How many are wanted, counted from the end. */
  last?: number;
}

/** Tells what a port of this program was earlier, oldest first. Undefined if that is not known. */
export type PastReader = (port: string, period: Period) => Promise<Moment[] | undefined> | Moment[] | undefined;

/** Not the run of a program, since the live entries have numbers of their own. */
const PAST = "past";

/** A page of moments. The time of each is also its number, so the next page begins with it. */
export function readMoments(all: readonly Moment[], query: HistoryQuery, pageSize = 500): HistoryPage {
  const { last, from = -Infinity, to = Infinity, cursor } = query;
  let items: (Entry | Gap)[] = [];
  for (const moment of all) {
    if ("gap" in moment) {
      const gap = { ...moment, from: Math.max(from, moment.from), to: Math.min(to, moment.to) };
      if (gap.from < gap.to) items.push(gap);
    } else if (moment.time >= from && moment.time < to) {
      const before = items.at(-1);
      // Only the last one of a millisecond matters.
      if (before && startOf(before) === moment.time) items.pop();
      items.push({ run: PAST, seq: moment.time, time: moment.time, value: moment.value });
    }
  }
  if (cursor) items = items.filter((item) => startOf(item) >= Number(cursor));
  else if (last !== undefined) {
    const entries = items.flatMap((item, index) => (isGap(item) ? [] : [index]));
    if (last < entries.length) items = last > 0 ? items.slice(entries.at(-last)) : [];
  }
  const length = pageLength(items, pageSize);
  const next = items[length];
  return { entries: items.slice(0, length), next: next ? String(startOf(next)) : "" };
}

// --- Reading a period ---

export interface HistoryPort {
  history(query?: HistoryQuery): Promise<HistoryPage>;
}
/** What history consists of. */
export type Item = Entry | Gap;
export const isGap = (item: Item): item is Gap => "gap" in item;
export const startOf = (item: Item) => (isGap(item) ? item.from : item.time);

export interface Loaded {
  /** Oldest first. The first one can be older than the period, since its value held until then. */
  items: Item[];
  /** Set if there was too much: what came before this time was not read. */
  since: number | null;
}

/** A browser can draw more than this, but nobody can see it. */
const MOST = 40_000;
const PART = 5_000;

/** Reads a period from its end, so that the newest entries are there if there are too many. */
export async function loadHistory(
  port: HistoryPort,
  from: number,
  to: number,
  { most = MOST, part = PART, isStopped = (): boolean => false } = {},
): Promise<Loaded> {
  let items: Item[] = [];
  let count = 0;
  let end = to;
  while (!isStopped()) {
    const read = await readAll(port, { from, to: end, last: part });
    const size = read.filter((item) => !isGap(item)).length;
    // The parts meet within one millisecond, so what happened in it comes twice.
    const known = items.filter((item) => startOf(item) === end - 1);
    const added = read.filter((item) => !known.some((other) => isSameItem(item, other)));
    items = [...added, ...items];
    count += size;
    if (size < part || added.length === 0) {
      const before = (await readAll(port, { to: from, last: 1 })).slice(-2);
      const latest = before.at(-1);
      // If it ends with a gap, nobody knows what was true when the period began.
      if (latest && !isGap(latest)) items = [latest, ...items];
      return { items, since: null };
    }
    const first = startOf(added[0]!);
    if (count >= most) return { items, since: first };
    end = first + 1;
  }
  return { items, since: null };
}

async function readAll(port: HistoryPort, query: HistoryQuery): Promise<Item[]> {
  const all: Item[] = [];
  for (let cursor = ""; ; ) {
    const page = await port.history(cursor ? { ...query, cursor } : query);
    all.push(...page.entries);
    if (!(cursor = page.next)) return all;
  }
}

const isSameItem = (a: Item, b: Item) =>
  isGap(a) || isGap(b) ? startOf(a) === startOf(b) && isGap(a) === isGap(b) : a.time === b.time && a.run === b.run && a.seq === b.seq;
