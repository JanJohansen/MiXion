import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import cases from "@mixion/protocol-tests/history.json";
import type { Entry, Gap, HistoryQuery } from "@mixion/sdk";
import { HistoryStore, type RecordedPort } from "../server/store";

const DAY = 24 * 60 * 60 * 1000;
const cleanUps: (() => void)[] = [];
afterEach(() => {
  for (const cleanUp of cleanUps.splice(0).reverse()) cleanUp();
});

function temporaryFile(): string {
  const folder = mkdtempSync(join(tmpdir(), "mixion-"));
  cleanUps.push(() => rmSync(folder, { recursive: true, force: true }));
  return join(folder, "history.sqlite");
}

function open(now: () => number, file = ":memory:", pageEntries?: number): HistoryStore {
  const store = new HistoryStore(file, now, pageEntries);
  cleanUps.push(() => store.close());
  return store;
}

function readAll(store: HistoryStore, query: HistoryQuery = {}): (Entry | Gap)[] {
  const all: (Entry | Gap)[] = [];
  for (let cursor = ""; ; ) {
    const page = store.read("a/b", "outs.x", cursor ? { ...query, cursor } : query);
    all.push(...page.entries);
    if (!(cursor = page.next)) return all;
  }
}

const add = (store: HistoryStore, row: RecordedPort, time: number, seq: number, value: unknown = seq, run = "a") =>
  store.add(row, { run, seq, time, value: value as number });

test.each(cases.map((item) => [item.name, item] as const))("%s", (_, item) => {
  const { entries, periods = [[0, null]], now = 10_000, query, result } = item;
  for (const pageEntries of [1, 2, 1000]) {
    const store = open(() => now, ":memory:", pageEntries);
    const row = store.keep("a/b", "outs.x", 30);
    for (const [start, end] of periods) {
      store.startPeriod(row, start!);
      store.changePeriod(row, { end: end!, wasLost: false });
    }
    for (const [run, seq, time, value] of entries) add(store, row, time as number, seq as number, value, run as string);
    const read = readAll(store, query).map((item) =>
      "gap" in item ? item : [item.run, item.seq, item.time, item.value],
    );
    expect(read).toEqual(result as typeof read);
  }
});

test("large values make smaller pages", () => {
  const store = open(() => 10_000);
  const row = store.keep("a/b", "outs.x", 30);
  store.startPeriod(row, 0);
  for (let seq = 1; seq <= 10; seq++) add(store, row, seq, seq, "x".repeat(90_000));
  const page = store.read("a/b", "outs.x", {});
  expect(page.entries.length).toBe(2);
  expect(readAll(store).length).toBe(10);
});

test("a port that is not recorded has no history", () => {
  const store = open(() => 10_000);
  expect(() => store.read("a/b", "outs.x", {})).toThrow("is not recorded");
});

test("old entries are removed, but not the value that still holds", () => {
  let now = 10 * DAY;
  const file = temporaryFile();
  const store = open(() => now, file);
  const row = store.keep("a/b", "outs.x", 2);
  store.startPeriod(row, 1 * DAY);
  for (let seq = 1; seq <= 45_000; seq++) add(store, row, 1 * DAY + seq, seq, "some text to fill the disk");
  store.flush();
  const before = store.size;
  let rounds = 1;
  while (store.cleanUp(row, true) === false) rounds++;
  expect(rounds).toBeGreaterThan(1); // It leaves room for other things in between.
  expect(readAll(store)).toEqual([
    { run: "a", seq: 45_000, time: 1 * DAY + 45_000, value: "some text to fill the disk" },
  ]);
  expect(readAll(store, { from: 7 * DAY })).toEqual([{ gap: true, from: 7 * DAY, to: 8 * DAY }]);
  store.shrink();
  expect(store.size).toBeLessThan(before / 10);

  // Events have no value that holds, and what has ended altogether goes altogether.
  const events = store.keep("a/b", "events.y", 2);
  store.startPeriod(events, 1 * DAY);
  add(store, events, 2 * DAY, 1);
  add(store, events, 9 * DAY, 2);
  expect(store.cleanUp(events, false)).toBe(true);
  expect(store.read("a/b", "events.y", {}).entries).toMatchObject([{ seq: 2 }]);
  store.changePeriod(events, { end: 10 * DAY, wasLost: false });
  now = 13 * DAY;
  expect(store.cleanUp(events, false)).toBe("empty");
  store.remove(events);
  expect(store.find("a/b", "events.y")).toBeNull();
});

test("a gap begins when this program was killed", () => {
  const file = temporaryFile();
  let now = 1000;
  const first = new HistoryStore(file, () => now);
  const row = first.keep("a/b", "outs.x", 30);
  first.startPeriod(row, 1000);
  add(first, row, 1000, 1);
  first.close(); // It ends no periods, so the file is like after a crash.
  const db = new Database(file);
  expect(db.query("SELECT end FROM periods").get()).toEqual({ end: null });
  db.close();
  now = 8000;
  const second = open(() => now, file);
  expect(readAll(second)).toEqual([
    { run: "a", seq: 1, time: 1000, value: 1 },
    { gap: true, from: 1000, to: 8000 },
  ]);
});

test("a file from a newer version is refused", () => {
  const file = temporaryFile();
  const db = new Database(file, { create: true });
  db.run("PRAGMA user_version = 99");
  db.close();
  expect(() => new HistoryStore(file)).toThrow("newer version");
});

test("a file from an earlier version is refused, and is not changed", () => {
  const file = temporaryFile();
  const db = new Database(file, { create: true });
  db.run("PRAGMA user_version = 1");
  db.close();
  const before = readFileSync(file);
  expect(() => new HistoryStore(file)).toThrow("bun mixion convert");
  expect(readFileSync(file)).toEqual(before);
});
