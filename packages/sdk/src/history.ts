// The history that a program keeps in memory for its own ports (DESIGN 6.4).

import type { Entry, HistoryPage, HistoryQuery } from "@mixion/core";

/** A page of entries from one run, oldest first. */
export function readEntries(
  all: readonly Entry[],
  { last, from = -Infinity, to = Infinity, cursor }: HistoryQuery,
  pageSize = 500,
): HistoryPage {
  let entries = all.filter(({ time }) => time >= from && time < to);
  if (cursor) entries = entries.filter((entry) => entry.seq >= Number(cursor));
  else if (last !== undefined) entries = last > 0 ? entries.slice(-last) : [];
  const next = entries[pageSize];
  return { entries: entries.slice(0, pageSize), next: next ? String(next.seq) : "" };
}
