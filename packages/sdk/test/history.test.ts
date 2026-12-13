// The history that a program keeps itself. The cases are shared with other clients, and with
// the Recorder, which also runs those about gaps.

import { expect, test } from "bun:test";
import type { Entry, HistoryQuery } from "@mixion/core";
import cases from "@mixion/protocol-tests/history.json";
import { readEntries } from "../src/history";

const isAboutOneRun = ({ entries }: (typeof cases)[number]) => new Set(entries.map(([run]) => run)).size === 1;
const known = cases.filter((item) => !item.periods && isAboutOneRun(item));

test.each(known.map((item) => [item.name, item] as const))("%s", (_, { entries, query, result }) => {
  const all = entries.map(([run, seq, time, value]) => ({ run, seq, time, value }) as Entry);
  for (const pageSize of [1, 2, 500]) {
    const read: Entry[] = [];
    for (let cursor = ""; ; ) {
      const page = readEntries(all, { ...(query as HistoryQuery), ...(cursor && { cursor }) }, pageSize);
      read.push(...(page.entries as Entry[]));
      if (!(cursor = page.next)) break;
    }
    const found: unknown = read.map(({ run, seq, time, value }) => [run, seq, time, value]);
    expect(found).toEqual(result);
  }
});
