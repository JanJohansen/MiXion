// Runs packages/protocol-tests/sounds.json.

import { expect, test } from "bun:test";
import cases from "@mixion/protocol-tests/sounds.json";
import { readSound, writeSound } from "../src";

const fromHex = (text: string) => Uint8Array.from(Buffer.from(text, "hex"));

test.each(cases)("$name", ({ data, error, sampleRate, channels, samples }: any) => {
  if (error) return expect(() => readSound(fromHex(data))).toThrow(expect.objectContaining({ code: error }));
  const sound = { sampleRate, channels, samples: Int16Array.from(samples) };
  expect(readSound(fromHex(data))).toEqual(sound);
  expect(Buffer.from(writeSound(sound)).toString("hex")).toBe(data);
});

test("sound can be read from the middle of other bytes, and a part of a list can be written", () => {
  const { data } = cases[0]!;
  expect(readSound(fromHex(`ff${data}`).subarray(1)).samples).toHaveLength(5);
  const part = new Int16Array([9, 1, 2, 9]).subarray(1, 3);
  expect([...readSound(writeSound({ sampleRate: 8000, channels: 1, samples: part })).samples]).toEqual([1, 2]);
});

test("sound that makes no sense is not written", () => {
  const samples = new Int16Array(3);
  expect(() => writeSound({ sampleRate: 48_000, channels: 2, samples })).toThrow("Each channel");
  expect(() => writeSound({ sampleRate: 48_000, channels: 0, samples })).toThrow("channels");
  expect(() => writeSound({ sampleRate: 0.5, channels: 1, samples })).toThrow("samples per second");
});
