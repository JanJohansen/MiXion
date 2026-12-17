import { expect, test } from "bun:test";
import { evenOut, levelsOf, mix, NOISE_RATE, removeNoise } from "../web/clean";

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
  const { cleaned, speech, size } = await removeNoise(noise);
  const energy = (samples: Float32Array) => samples.reduce((sum, sample) => sum + sample ** 2, 0);
  expect([cleaned.length, speech.length, size]).toEqual([noise.length, 100, 480]);
  expect(energy(cleaned)).toBeLessThan(energy(noise) / 100);
  expect(speech.every((chance) => chance >= 0 && chance <= 1)).toBe(true);
});

test("it is mixed with the original, and pauses become quieter without a step", () => {
  const size = 4;
  const original = new Float32Array(40).fill(1);
  // Somebody speaks in the first two pieces, and then not.
  const denoised = { cleaned: new Float32Array(40).fill(0.5), speech: Float32Array.of(1, 1, ...new Array(8).fill(0)), size };
  const at = (samples: Float32Array, index: number) => Math.round(samples[index]! * 1000) / 1000;
  const none = mix(original, denoised, { strength: 0, pauses: 0 });
  expect(none).toEqual(original);
  const half = mix(original, denoised, { strength: 0.5, pauses: 0 });
  expect(at(half, 0)).toBe(0.75);
  // Speech is held for 100 ms, so this sound is too short to see a pause in.
  expect(at(mix(original, denoised, { strength: 1, pauses: 1 }), 39)).toBe(0.5);
});

test("a long pause becomes silent, and speech stays", () => {
  const size = 480;
  const pieces = 60;
  const original = new Float32Array(pieces * size).fill(1);
  const speech = Float32Array.from({ length: pieces }, (_, piece) => (piece < 10 ? 1 : 0));
  const mixed = mix(original, { cleaned: original, speech, size }, { strength: 1, pauses: 1 });
  expect(mixed[5 * size]).toBe(1);
  expect(mixed[(pieces - 1) * size]).toBe(0);
  // From one to the other, without a step larger than one piece allows.
  let step = 0;
  for (let index = 1; index < mixed.length; index++) step = Math.max(step, Math.abs(mixed[index]! - mixed[index - 1]!));
  expect(step).toBeLessThanOrEqual(1 / size + 1e-6);
});
