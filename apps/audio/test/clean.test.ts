import { expect, test } from "bun:test";
import { evenOut, levelsOf, NOISE_RATE, removeNoise } from "../web/clean";

// The library only runs where it believes that it is in a page.
globalThis.window ??= globalThis as never;

const RATE = 24_000;
/** A tone of 200 Hz, with a pause of silence before it. */
const speech = (loudness: number, pause = 0.5, seconds = 1) =>
  Int16Array.from({ length: (pause + seconds) * RATE }, (_, at) => (at < pause * RATE ? 0 : Math.round(Math.sin((2 * Math.PI * 200 * at) / RATE) * loudness)));
const loudestOf = (samples: Int16Array) => samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);

test("speech gets the same level, also with a long pause, and the loudest part is not cut", () => {
  const sound = (samples: Int16Array) => evenOut({ sampleRate: RATE, channels: 1, samples });
  const quiet = sound(speech(300));
  const loud = sound(speech(20_000, 3));
  // A tone at -20 dBFS has a peak that is 1.41 times higher.
  expect(Math.max(...levelsOf(quiet))).toBeCloseTo(3277, -1);
  expect(Math.max(...levelsOf(loud))).toBeCloseTo(3277, -1);
  // A click in it would be cut, so the rest becomes quieter instead.
  const clicked = speech(1000);
  clicked[20_000] = 30_000;
  expect(loudestOf(sound(clicked).samples)).toBeLessThanOrEqual(0.89 * 32_767 + 1);
  // Not more than 20 times, which would only make noise louder.
  expect(loudestOf(sound(speech(10)).samples)).toBe(200);
  expect(sound(new Int16Array(100)).samples).toEqual(new Int16Array(100));
});

test("noise is removed", async () => {
  const noise = Float32Array.from({ length: NOISE_RATE }, () => (Math.random() - 0.5) * 0.1);
  const cleaned = await removeNoise(noise);
  const energy = (samples: Float32Array) => samples.reduce((sum, sample) => sum + sample ** 2, 0);
  expect(cleaned.length).toBe(noise.length);
  expect(energy(cleaned)).toBeLessThan(energy(noise) / 100);
});
