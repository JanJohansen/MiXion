import { expect, test } from "bun:test";
import { messageReader, packMessage } from "../src/messages";
import { mono, readWav, secondsOf, writeWav } from "../src/wav";

const audio = { sampleRate: 48_000, channels: 2, samples: Int16Array.from([1, 3, -32_768, 32_767]) };

test("what is written can be read", () => {
  expect(readWav(writeWav(audio))).toEqual(audio);
  expect(secondsOf(audio)).toBe(2 / 48_000);
  expect([...mono(audio).samples]).toEqual([2, 0]);
});

test("other parts of a file are passed over, and a wrong length is no problem", () => {
  const wav = writeWav(audio);
  const list = new TextEncoder().encode("LIST\x03\x00\x00\x00abc\x00");
  const longer = new Uint8Array([...wav.subarray(0, 36), ...list, ...wav.subarray(36)]);
  expect(readWav(longer)).toEqual(audio);
  new DataView(wav.buffer).setUint32(40, 0xffffffff, true);
  expect(readWav(wav)).toEqual(audio);
});

test("what is not a WAV file of 16 bits is refused", () => {
  const wav = writeWav(audio);
  expect(() => readWav(new Uint8Array())).toThrow("not a WAV file");
  expect(() => readWav(wav.subarray(0, 30))).toThrow("damaged");
  expect(() => readWav(wav.subarray(0, 40))).toThrow("no audio");
  wav[34] = 24;
  expect(() => readWav(wav)).toThrow("16 bits");
});

test("messages come together from any chunks", () => {
  const sent = [packMessage({ op: "a", text: "blå" }), packMessage({ op: "b" }, Uint8Array.from([1, 2, 3])), packMessage({ op: "c" })];
  const all = Uint8Array.from(sent.flatMap((bytes) => [...bytes]));
  for (const size of [1, 2, 7, 11, all.length]) {
    const got: unknown[] = [];
    const read = messageReader((message, bytes) => got.push([message, [...bytes]]));
    for (let at = 0; at < all.length; at += size) read(all.subarray(at, at + size));
    expect(got).toEqual([[{ op: "a", text: "blå" }, []], [{ op: "b" }, [1, 2, 3]], [{ op: "c" }, []]]);
  }
});
