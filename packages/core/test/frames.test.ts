// Runs packages/protocol-tests/frames.json.

import { expect, test } from "bun:test";
import cases from "@mixion/protocol-tests/frames.json";
import { MAX_FRAME_BYTES, readFrame, writeFrame } from "../src";

const fromHex = (text: string) => Uint8Array.from(Buffer.from(text, "hex"));
const toHex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

test.each(cases)("$name", ({ name: _, frame, error, data, ...header }: any) => {
  if (error) return expect(() => readFrame(fromHex(frame))).toThrow(expect.objectContaining({ code: error }));
  const { data: read, ...about } = readFrame(fromHex(frame));
  expect(about).toEqual(header);
  expect(toHex(read)).toBe(data);
  expect(toHex(writeFrame(header, fromHex(data)))).toBe(frame);
});

test("a frame can be read from the middle of other bytes", () => {
  const { frame, seq } = cases[0] as any;
  expect(readFrame(fromHex(`ffff${frame}`).subarray(2)).seq).toBe(seq);
});

test("a frame can be too large", () => {
  const header = { channel: 1, seq: 1, time: 0, start: false, end: false };
  expect(writeFrame(header, new Uint8Array(MAX_FRAME_BYTES - 20))).toHaveLength(MAX_FRAME_BYTES);
  expect(() => writeFrame(header, new Uint8Array(MAX_FRAME_BYTES - 19))).toThrow("may have");
});
