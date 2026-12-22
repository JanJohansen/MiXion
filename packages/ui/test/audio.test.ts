import { expect, test } from "bun:test";
import { apart, loudness, stereoOf } from "../src/audio";

test("channels are taken apart", () => {
  expect(apart(Int16Array.from([16_384, -16_384, 0, 8192]), 2).map((channel) => [...channel])).toEqual([
    [0.5, 0],
    [-0.5, 0.25],
  ]);
});

test("surround sound for two speakers has the voice of the centre in both, and what is behind on its own side", () => {
  const only = (channel: number) => stereoOf(Int16Array.from({ length: 8 }, (_, index) => (index === channel ? 32_000 : 0)), 8).map(([sample]) => sample!);
  const [left, right] = only(2);
  expect(left).toBeGreaterThan(0.2);
  expect(left).toBe(right!);
  expect(only(0)[1]).toBe(0);
  for (const channel of [4, 6]) expect(only(channel)[0]).toBeGreaterThan(only(channel)[1]!);
  for (const channel of [5, 7]) expect(only(channel)[1]).toBeGreaterThan(only(channel)[0]!);
  const loud = stereoOf(new Int16Array(8).fill(32_767), 8);
  expect(loud[0]![0]).toBeLessThanOrEqual(1);
});

test("loudness goes from silence to full", () => {
  expect(loudness(new Int16Array(10))).toBe(0);
  expect(loudness(new Int16Array())).toBe(0);
  expect(loudness(new Int16Array(10).fill(-32_768))).toBe(1);
  expect(loudness(new Int16Array(10).fill(1000))).toBeCloseTo(0.5, 1);
});
