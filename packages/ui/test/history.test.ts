import { expect, test } from "bun:test";
import type { Entry, HistoryQuery } from "@mixion/core";
import { addItem, itemAt, loadHistory, pathOf, spansOf, timeTicks, valueTicks } from "../src/history";
import { rulesFor, readRules } from "../src/recording";

const entry = (seq: number, time: number, value: number | boolean = seq): Entry => ({ run: "a", seq, time, value });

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

test("a line holds each value until the next one, and stops at a gap", () => {
  const items = [entry(1, 0, 5), entry(2, 20, 7), { gap: true, from: 30, to: 50 } as const, entry(3, 50, 6)];
  const spans = spansOf(items, 10, 60);
  expect(spans).toEqual([
    { from: 10, to: 20, value: 5 },
    { from: 20, to: 30, value: 7 },
    { from: 50, to: 60, value: 6 },
  ]);
  const scale = { x: (time: number) => time, y: (value: number) => -value };
  expect(pathOf(spans, scale)).toBe("M10 -5H20V-7H30M50 -6H60");
});

test("many values in one pixel are drawn as their range", () => {
  const items = Array.from({ length: 10_000 }, (_, index) => entry(index, index, index % 100));
  const path = pathOf(spansOf(items, 0, 10_000), { x: (time) => time / 100, y: (value) => value });
  expect(path.length).toBeLessThan(4000);
  expect(path).toContain("V0V99V99");
});

test("ticks are round numbers and whole hours", () => {
  expect(valueTicks(18.3, 22.9)).toEqual([18, 20, 22, 24]);
  expect(valueTicks(0.1, 0.3)).toEqual([0.1, 0.15, 0.2, 0.25, 0.3]);
  expect(valueTicks(5, 5)).toEqual([4, 4.5, 5, 5.5, 6]);
  expect(valueTicks(-3, 1200)[0]).toBeLessThanOrEqual(-3);
  const from = new Date(2026, 11, 13, 9, 20).getTime();
  const times = timeTicks(from, from + 24 * 3600_000, 8).map(({ time }) => new Date(time).getHours());
  expect(times).toEqual([12, 15, 18, 21, 0, 3, 6, 9]);
  expect(timeTicks(from, from + 30 * 24 * 3600_000, 6).length).toBeLessThanOrEqual(6);
});

test("what was true at a time", () => {
  const items = [entry(1, 10), { gap: true, from: 20, to: 30 } as const, entry(2, 30)];
  expect(itemAt(items, 5)).toBeUndefined();
  expect(itemAt(items, 15)).toBe(items[0]);
  expect(itemAt(items, 25)).toBe(items[1]);
  expect(itemAt(items, 99)).toBe(items[2]);
  expect(addItem(items.slice(0, 2), entry(2, 40)).slice(1)).toEqual([{ gap: true, from: 20, to: 40 }, entry(2, 40)]);
  expect(addItem(items, entry(2, 30))).toBe(items);
});

test("several rules for a port give the most that any of them gives", () => {
  const object = { id: "a/b", lineage: ["acme.Meter@2", "TemperatureSensor@1"], labels: { room: "hall" }, internal: false };
  const port = "outs.temperature";
  const rules = readRules({
    all: { select: { type: "TemperatureSensor@1", port }, minInterval: 60, keepDays: 365 },
    hall: { select: { type: "acme.*", port, labels: { room: "hall" } }, keepDays: 7 },
    attic: { select: { type: "*", port, labels: { room: "attic" } } },
    other: { select: { object: "a/c", port } },
  });
  expect(rulesFor(rules, object, port)).toEqual({ names: ["all", "hall"], minInterval: 0, keepDays: 365 });
  expect(rulesFor(rules, { ...object, internal: true }, port)).toBeNull();
  expect(rulesFor(rules, object, "outs.other")).toBeNull();
});
