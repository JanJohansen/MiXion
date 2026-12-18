import { expect, test } from "bun:test";
import type { Item, OwnedObject } from "@mixion/sdk";
import { tryOperator, waitFor, withoutDescription } from "@mixion/sdk/testing";
import operators from "..";
import { fewTicks, latestOf, linesOf, numberText, pointAt, rangeOf, type Shown, stopsOf, textOf, timeText } from "../controls/lines";
import { nameOf, type SentLine, toWords } from "../follow";
import { joinMarks, type Mark, marksOf, partsOf, thin } from "../kept";

const HOUR = 3_600_000;
const POINTS = [
  { time: 2000, value: 5 },
  { time: 1000, value: 3 },
];
const NOTHING: Shown = { lines: {}, hours: 1, points: [], values: [] };
const lines = (shown: Partial<Shown>, now = 9000) => linesOf({ ...NOTHING, ...shown }, now);

test("lists are kept as they are", async () => {
  const { node, stop } = await tryOperator(operators[0]!, { points: POINTS });
  expect(await node.ins.points!.get()).toEqual(POINTS);
  expect(await node.ins.steps!.get()).toBe(true);
  expect(await node.outs.lines!.get()).toEqual({});
  await stop();
});

/** A sensor that knows what it was earlier, and one that does not. */
async function withSensors() {
  const trial = await tryOperator(operators[0]!);
  const { source: hub, node } = trial;
  const asked: string[] = [];
  const started = Date.now();
  await hub.defineType({ name: "x.Sensor", version: 1, outs: { level: { type: "number", unit: "W" }, roomLevel: "number" } });
  const share = (key: string, name: string, history?: () => { time: number; value: number }[]) =>
    hub.share("x.Sensor@1", {
      key,
      name,
      outs: { level: 5 },
      ...(history && { history: (port: string) => (asked.push(port), port === "outs.level" ? history() : undefined) }),
    }) as Promise<OwnedObject>;
  const washer = await share("washer", "Washer", () => [
    { time: started - 30 * HOUR, value: 1 },
    { time: started - 2 * HOUR, value: 3 },
  ]);
  const heater = await share("heater", "Heater");
  const seen = { lines: {} as Record<string, SentLine> };
  const watch = () => node.outs.lines!.subscribe((value: any) => void (seen.lines = value));
  const valuesOf = (ref: string) => seen.lines[ref]?.parts.map(({ points }) => points.map(({ value }) => value));
  return { ...trial, asked, washer, heater, seen, watch, valuesOf, started };
}

async function until(isTrue: () => boolean): Promise<void> {
  const end = Date.now() + 5000;
  while (!isTrue()) {
    if (Date.now() > end) throw new Error(`Did not happen in time: ${isTrue}`);
    await Bun.sleep(10);
  }
}

test("each link gives a line, which begins with what happened earlier", async () => {
  const { node, source: hub, asked, washer, heater, seen, watch, valuesOf, started, stop } = await withSensors();
  await hub.link(washer.outs.level!, node.ins.numbers!);
  const link = await hub.link(heater.outs.level!, node.ins.numbers!);
  await Bun.sleep(50);
  // Nobody has looked yet.
  expect(asked).toEqual([]);

  const stopWatching = watch();
  const [first, second] = [washer.outs.level!.ref, heater.outs.level!.ref];
  await until(() => valuesOf(first)?.[0]?.length === 3 && seen.lines[second]?.name === "Heater");
  expect(seen.lines[first]).toMatchObject({ name: "Washer", unit: "W", order: 0, live: true });
  expect(seen.lines[second]).toMatchObject({ name: "Heater", order: 1, live: true });
  expect(valuesOf(first)).toEqual([[1, 3, 5]]);
  expect(valuesOf(second)).toEqual([[5]]);
  // What was true when the day began.
  expect(seen.lines[first]!.parts[0]!.points[0]!.time).toBeGreaterThan(started - 25 * HOUR);

  const { to } = seen.lines[second]!.parts[0]!;
  washer.outs.level!.set(8);
  await until(() => valuesOf(first)![0]!.length === 4);
  // Only the line that has changed is sent again.
  expect(seen.lines[second]!.parts[0]!.to).toBe(to);
  washer.outs.level!.set(8, { stale: true });
  await until(() => !seen.lines[first]!.live);
  washer.outs.level!.set(null);
  washer.outs.level!.set(0);
  await until(() => valuesOf(first)!.length === 2);
  expect(valuesOf(first)).toEqual([[1, 3, 5, 8], [0]]);

  await hub.unlink(link.id);
  await until(() => Object.keys(seen.lines).length === 1);
  stopWatching();
  await stop();
});

test("a source without a value has no line yet, and is not 0", async () => {
  const { node, source: hub, washer, heater, seen, watch, stop } = await withSensors();
  await hub.link(heater.outs.roomLevel!, node.ins.numbers!);
  await hub.link(washer.outs.level!, node.ins.numbers!);
  watch();
  await until(() => Object.keys(seen.lines).length === 2);
  expect(seen.lines[heater.outs.roomLevel!.ref]).toMatchObject({ live: false, parts: [] });
  expect(linesOf({ ...NOTHING, lines: seen.lines }, Date.now())).toHaveLength(1);
  await stop();
});

test("other hours are read again", async () => {
  const { node, source: hub, washer, watch, valuesOf, stop } = await withSensors();
  await hub.link(washer.outs.level!, node.ins.numbers!);
  watch();
  const ref = washer.outs.level!.ref;
  await until(() => valuesOf(ref)?.[0]?.length === 3);
  await node.ins.hours!.set(1);
  await until(() => valuesOf(ref)?.[0]?.length === 2);
  await node.ins.hours!.set(48);
  await until(() => valuesOf(ref)?.[0]?.length === 3);
  await waitFor(node.ins.hours!, 48);
  await stop();
});

test("history and what has been seen become one line, with holes", () => {
  const items: Item[] = [
    { run: "a", seq: 1, time: 10, value: 1 },
    { gap: true, from: 20, to: 30 },
    { run: "b", seq: 1, time: 30, value: 2 },
    { run: "b", seq: 2, time: 40, value: 2 },
  ];
  const early = marksOf(items);
  expect(early).toEqual([{ time: 10, value: 1 }, { time: 20, value: null }, { time: 30, value: 2 }]);
  const all = joinMarks(early, [{ time: 25, value: 1 }, { time: 50, value: 2 }, { time: 60, value: 3 }]);
  expect(all.slice(3)).toEqual([{ time: 60, value: 3 }]);
  expect(partsOf(all, 70)).toEqual([
    { points: [{ time: 10, value: 1 }], to: 20 },
    { points: [{ time: 30, value: 2 }, { time: 60, value: 3 }], to: 70 },
  ]);
});

test("a long line keeps its peaks and its holes", () => {
  const marks: Mark[] = Array.from({ length: 20_000 }, (_, time) => ({ time, value: time % 7 }));
  marks[7777]!.value = 100;
  marks[12_345]!.value = null;
  marks[19_990]!.value = -50;
  const kept = thin(marks, 100, 20_000, 600);
  expect(kept.length).toBeLessThan(610);
  const values = kept.map(({ value }) => value);
  for (const value of [100, null, -50]) expect(values).toContain(value);
  expect(kept[0]).toEqual({ time: 100, value: 100 % 7 });
  expect(kept.at(-1)).toEqual(marks.at(-1)!);
  expect(kept.map(({ time }) => time)).toEqual(kept.map(({ time }) => time).sort((a, b) => a - b));
});

test("the names tell what is different", () => {
  const all = [
    { object: "Power", port: "Solar" },
    { object: "Power", port: "Wind" },
  ];
  expect(nameOf(all[0]!, all.slice(0, 1))).toBe("Power");
  expect(nameOf(all[0]!, all)).toBe("Solar");
  const more = [...all, { object: "Washer", port: "Power" }];
  expect(more.map((line) => nameOf(line, more))).toEqual(["Power, Solar", "Power, Wind", "Washer"]);
  expect(toWords("onshoreWind")).toBe("Onshore wind");
});

test("points are drawn by time, and values alone by their place", () => {
  expect(lines({})).toEqual([]);
  const plain = { name: "", unit: "", order: 0 };
  expect(lines({ values: [4, 8] })).toEqual([{ ...plain, isTime: false, points: [{ at: 1, value: 4 }, { at: 2, value: 8 }] }]);
  expect(lines({ points: POINTS, values: [1] })).toEqual([
    { ...plain, isTime: true, points: [{ at: 1000, value: 3 }, { at: 2000, value: 5 }] },
  ]);
});

test("a line goes on until now, unless nobody knows its value", () => {
  const now = 2 * HOUR;
  const line = (order: number, more: Partial<SentLine>): SentLine => ({ name: "", unit: "", order, live: true, parts: [], ...more });
  const points = [{ time: 0, value: 1 }, { time: HOUR - 5, value: 2 }, { time: HOUR + 5, value: 3 }];
  const parts = [{ points, to: HOUR + 10 }, { points: [{ time: HOUR + 20, value: 4 }], to: HOUR + 30 }];
  const [live, lost] = lines({ lines: { b: line(1, { live: false, parts }), a: line(0, { parts }) } }, now);
  const before = [
    { at: HOUR, value: 2 },
    { at: HOUR + 5, value: 3 },
    { at: HOUR + 10, value: 3 },
    { at: HOUR + 10, value: null },
    { at: HOUR + 20, value: 4 },
  ];
  expect(live!.points).toEqual([...before, { at: now, value: 4 }]);
  expect(lost!.points).toEqual([...before, { at: HOUR + 30, value: 4 }, { at: HOUR + 30, value: null }]);
  expect([latestOf(live!), latestOf(lost!)]).toEqual([4, null]);
  expect(rangeOf([live!, lost!], "value")).toEqual([2, 4]);
  expect(pointAt(lost!, HOUR + 15, true)?.value).toBeNull();
  expect(stopsOf([live!, lost!])).toEqual([0, 5, 10, 20, 30, HOUR].map((after) => HOUR + after));
  // A list is another line, with a colour of its own.
  expect(lines({ lines: { a: line(0, { parts }) }, points: POINTS }, now)[1]).toMatchObject({ order: 1, name: "" });
  expect(textOf({ name: "Outside", unit: "°C" }, 4.5)).toBe("Outside 4.5 °C");
  expect(textOf({ name: "Outside", unit: "°C" }, null)).toBe("Outside –");
});

test("there is room around values that are all the same", () => {
  const from = (...values: number[]) => lines({ values });
  expect(rangeOf(from(3, -2, 7), "value")).toEqual([-2, 7]);
  expect(rangeOf(from(0, 0), "value")).toEqual([-1, 1]);
  expect(rangeOf(from(500), "value")).toEqual([450, 550]);
  expect(rangeOf(from(500), "at")).toEqual([0, 2]);
});

test("with steps, a value is true until the next one", () => {
  const [line] = lines({ points: POINTS });
  expect(pointAt(line!, 1900, true)?.value).toBe(3);
  expect(pointAt(line!, 1900, false)?.value).toBe(5);
  expect(pointAt(line!, 0, true)?.value).toBe(3);
  expect(pointAt(line!, 9000, true)?.value).toBe(5);
});

test("there are never more ticks than there is room for", () => {
  const ticks = Array.from({ length: 10 }, (_, index) => index);
  expect(fewTicks(ticks, 10, false)).toEqual(ticks);
  expect(fewTicks(ticks, 4, false)).toEqual([0, 3, 6, 9]);
  expect(fewTicks([1, 1.5, 2], 4, false)).toEqual([1, 2]);
  expect(fewTicks([1000, 1200, 1400, 2000], 4, true)).toEqual([1000, 2000]);
});

test("texts are as short as they can be", () => {
  expect(numberText(0.1 + 0.2)).toBe("0.3");
  expect(numberText(21)).toBe("21");
  const noon = new Date(2026, 11, 14, 12, 0, 5).getTime();
  expect(timeText(noon, 60_000)).toMatch(/12.00.05/);
  expect(timeText(noon, 3_600_000)).toMatch(/^12.00$/);
  expect(timeText(noon, 9e8)).toContain("14");
});

test("every node and port says what it is for", () => expect(withoutDescription(operators)).toEqual([]));
