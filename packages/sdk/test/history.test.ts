// The history that a program keeps itself. The cases are shared with other clients, and with
// the Recorder, which also runs those about gaps.

import { expect, test } from "bun:test";
import { Broker, type Entry, type HistoryQuery } from "@mixion/core";
import cases from "@mixion/protocol-tests/history.json";
import { loadHistory, type Moment, type Period, readEntries, readMoments } from "../src/history";
import { createHub } from "../src/hub";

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

// --- Reading a period ---

const entry = (seq: number, time: number): Entry => ({ run: "a", seq, time, value: seq });

/** Answers as a hub does, in pages of three. */
function portWith(all: Entry[]) {
  const queries: HistoryQuery[] = [];
  return {
    queries,
    async history(query: HistoryQuery = {}) {
      queries.push(query);
      const { from = -Infinity, to = Infinity, last, cursor } = query;
      let entries = all.filter(({ time }) => time >= from && time < to);
      if (last !== undefined) entries = entries.slice(-last);
      const start = Number(cursor ?? 0);
      return { entries: entries.slice(start, start + 3), next: start + 3 < entries.length ? String(start + 3) : "" };
    },
  };
}

test("a period is read from its end, with the value that held when it began", async () => {
  const all = Array.from({ length: 50 }, (_, index) => entry(index + 1, 100 + Math.floor(index / 3) * 10));
  for (const part of [4, 5, 10, 100]) {
    const { items, since } = await loadHistory(portWith(all), 150, 240, { part });
    expect(since).toBeNull();
    expect(items).toEqual([all[14]!, ...all.filter(({ time }) => time >= 150 && time < 240)]);
  }
  const { items, since } = await loadHistory(portWith(all), 0, 1000, { part: 10, most: 20 });
  expect(items.at(-1)).toEqual(all.at(-1)!);
  expect(items.length).toBeLessThan(30);
  expect(since).toBe((items[0] as Entry).time);
});

// --- What an owner can find out ---

test("moments are read in pages, and gaps are cut off at the ends", () => {
  const all: Moment[] = [
    { time: 10, value: 1 },
    { time: 20, value: 2 },
    { time: 20, value: 3 },
    { gap: true, from: 30, to: 50 },
    { time: 50, value: 4 },
  ];
  const past = (time: number, value: number) => ({ run: "past", seq: time, time, value });
  const read = (query: HistoryQuery, size?: number) => readMoments(all, query, size);
  expect(read({}).entries).toEqual([past(10, 1), past(20, 3), { gap: true, from: 30, to: 50 }, past(50, 4)]);
  expect(read({ from: 40, to: 50 }).entries).toEqual([{ gap: true, from: 40, to: 50 }]);
  expect(read({ last: 2 }).entries).toEqual([past(20, 3), { gap: true, from: 30, to: 50 }, past(50, 4)]);
  expect(read({ last: 1, to: 20 }).entries).toEqual([past(10, 1)]);
  expect(read({ last: 0 }).entries).toEqual([]);
  const first = read({ last: 3 }, 3);
  expect(first.next).toBe("50");
  expect(read({ last: 3, cursor: first.next }, 3)).toEqual({ entries: [past(50, 4)], next: "" });
});

test("an owner answers for what it can find out, and is asked once for a long answer", async () => {
  const broker = new Broker({ onWarning: () => {} });
  const owner = createHub({ broker, uid: "owner" });
  const user = createHub({ broker, uid: "user" });
  const asked: [string, Period][] = [];
  const moments = Array.from({ length: 1200 }, (_, index) => ({ time: 1000 + index, value: index }));
  await owner.defineType({ name: "x.Sensor", version: 1, outs: { level: "number", other: "number" } });
  await owner.share("x.Sensor@1", {
    key: "sensor",
    history: async (port, period) => {
      asked.push([port, period]);
      return port === "outs.level" ? moments : undefined;
    },
  });
  const sensor = user.object("owner/sensor");
  const { items } = await loadHistory(sensor.port("outs.level"), 1100, 2200);
  expect(items).toHaveLength(1101);
  expect((items[0] as Entry).value).toBe(99);
  expect(asked).toEqual([
    ["outs.level", { from: 1100, to: 2200, last: 5000 }],
    ["outs.level", { to: 1100, last: 1 }],
  ]);
  await expect(sensor.port("outs.other").history({ last: 1 })).rejects.toMatchObject({ code: "no_history" });
  // Without an end, it is now.
  expect(asked.at(-1)![1].to).toBeGreaterThan(Date.now() - 5000);
  for (const hub of [owner, user]) hub.close();
  broker.close();
});

test("a page ends before it is too large for the hub, and nothing is lost", () => {
  const text = "a".repeat(50_000);
  const times = Array.from({ length: 200 }, (_, index) => index + 1);
  const entries = times.map((time) => ({ run: "a", seq: time, time, value: text }) as Entry);
  const moments = times.map((time) => ({ time, value: text }));
  const readers = [(query: HistoryQuery) => readEntries(entries, query), (query: HistoryQuery) => readMoments(moments, query)];
  for (const read of readers) {
    const seen: number[] = [];
    let pages = 0;
    for (let cursor = ""; ; ) {
      const page = read({ last: 150, ...(cursor && { cursor }) });
      expect(JSON.stringify(page).length).toBeLessThan(1024 * 1024 / 2);
      seen.push(...page.entries.map((item) => (item as Entry).time));
      pages++;
      if (!(cursor = page.next)) break;
    }
    expect(seen).toEqual(times.slice(-150));
    expect(pages).toBeGreaterThan(10);
  }
  // One that is too large by itself is still tried, and the hub tells what is wrong with it.
  expect(readMoments([{ time: 1, value: "a".repeat(900_000) }], { last: 1 }).entries).toHaveLength(1);
});
