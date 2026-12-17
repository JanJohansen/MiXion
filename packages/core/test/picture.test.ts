// Runs packages/protocol-tests/pictures.json.

import { expect, test } from "bun:test";
import cases from "@mixion/protocol-tests/pictures.json";
import { isWhole, readPicture, writePicture } from "../src";

const fromHex = (text: string) => Uint8Array.from(Buffer.from(text, "hex"));
const toHex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

test.each(cases)("$name", ({ data, error, format, picture, isOnlyRead, isStart }: any) => {
  if (error) return expect(() => readPicture(fromHex(data))).toThrow(expect.objectContaining({ code: error }));
  // Also from the middle of other bytes, as in a frame.
  const read = readPicture(fromHex(`ff${data}`).subarray(1));
  expect([read.format, toHex(read.data)]).toEqual([format, picture]);
  if (isStart !== undefined) expect(isWhole(read)).toBe(isStart);
  if (!isOnlyRead) expect(toHex(writePicture({ format, data: fromHex(picture) }))).toBe(data);
});

test("a picture that makes no sense is not written", () => {
  expect(() => writePicture({ format: "jpeg", data: new Uint8Array() })).toThrow("empty");
  expect(() => writePicture({ format: "gif" as never, data: new Uint8Array(1) })).toThrow("gif");
});
