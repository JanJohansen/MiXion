import { expect, test } from "bun:test";
import { tryOperator } from "@mixion/sdk/testing";
import operators from "..";
import { fewTicks, linesOf, numberText, pointAt, rangeOf, timeText } from "../controls/lines";

const POINTS = [
  { time: 2000, value: 5 },
  { time: 1000, value: 3 },
];

test("the node has what the page draws, and nothing else", async () => {
  const { node, stop } = await tryOperator(operators[0]!, { points: POINTS });
  expect(await node.ins.points!.get()).toEqual(POINTS);
  expect(await node.ins.steps!.get()).toBe(true);
  await stop();
});

test("points are drawn by time, and values alone by their place", () => {
  expect(linesOf({ points: [], values: [] })).toEqual([]);
  expect(linesOf({ points: [], values: [4, 8] })).toEqual([
    { name: "", isTime: false, points: [{ at: 1, value: 4 }, { at: 2, value: 8 }] },
  ]);
  expect(linesOf({ points: POINTS, values: [1] })).toEqual([
    { name: "", isTime: true, points: [{ at: 1000, value: 3 }, { at: 2000, value: 5 }] },
  ]);
});

test("there is room around values that are all the same", () => {
  const lines = (...values: number[]) => linesOf({ points: [], values });
  expect(rangeOf(lines(3, -2, 7), "value")).toEqual([-2, 7]);
  expect(rangeOf(lines(0, 0), "value")).toEqual([-1, 1]);
  expect(rangeOf(lines(500), "value")).toEqual([450, 550]);
  expect(rangeOf(lines(500), "at")).toEqual([0, 2]);
});

test("with steps, a value is true until the next one", () => {
  const [line] = linesOf({ points: POINTS, values: [] });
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
