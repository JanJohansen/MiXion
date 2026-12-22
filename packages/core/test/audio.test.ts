// Runs packages/protocol-tests/audio.json.

import { expect, test } from "bun:test";
import cases from "@mixion/protocol-tests/audio.json";
import { readAudioFrame, writeAudioFrame } from "../src";

const fromHex = (text: string) => Uint8Array.from(Buffer.from(text, "hex"));

test.each(cases)("$name", ({ data, error, sampleRate, channels, samples }: any) => {
  if (error) return expect(() => readAudioFrame(fromHex(data))).toThrow(expect.objectContaining({ code: error }));
  const frame = { sampleRate, channels, samples: Int16Array.from(samples) };
  expect(readAudioFrame(fromHex(data))).toEqual(frame);
  expect(Buffer.from(writeAudioFrame(frame)).toString("hex")).toBe(data);
});

test("audio can be read from the middle of other bytes, and a part of a list can be written", () => {
  const { data } = cases[0]!;
  expect(readAudioFrame(fromHex(`ff${data}`).subarray(1)).samples).toHaveLength(5);
  const part = new Int16Array([9, 1, 2, 9]).subarray(1, 3);
  expect([...readAudioFrame(writeAudioFrame({ sampleRate: 8000, channels: 1, samples: part })).samples]).toEqual([1, 2]);
});

test("audio that makes no sense is not written", () => {
  const samples = new Int16Array(3);
  expect(() => writeAudioFrame({ sampleRate: 48_000, channels: 2, samples })).toThrow("Each channel");
  expect(() => writeAudioFrame({ sampleRate: 48_000, channels: 0, samples })).toThrow("channels");
  expect(() => writeAudioFrame({ sampleRate: 0.5, channels: 1, samples })).toThrow("samples per second");
});
