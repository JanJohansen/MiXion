import { expect, test } from "bun:test";
import { evenOut, inParts, levelsOf, mix, NOISE_RATE, removeNoise } from "../web/clean";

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

test("what is cleaned comes at the same time as the original, also at the end", async () => {
  // Something like a voice: many harmonics, which become louder and quieter like syllables.
  const voice = Float32Array.from({ length: 2 * NOISE_RATE + 100 }, (_, at) => {
    const time = at / NOISE_RATE;
    let sum = 0;
    for (let harmonic = 1; harmonic <= 20; harmonic++) sum += Math.sin(2 * Math.PI * (140 * harmonic * time + 2 * harmonic * Math.sin(5 * time))) / harmonic;
    return sum * 0.1 * Math.sin(Math.PI * 3 * time) ** 2;
  });
  const { cleaned } = await removeNoise(voice);
  const likeness = (late: number) => {
    let sum = 0;
    for (let at = NOISE_RATE / 2; at < voice.length - 2000; at++) sum += voice[at]! * cleaned[at + late]!;
    return sum;
  };
  const lates = Array.from({ length: 201 }, (_, index) => (index - 100) * 12);
  const best = lates.reduce((one, other) => (likeness(other) > likeness(one) ? other : one));
  expect(likeness(0)).toBeGreaterThan(0);
  expect(Math.abs(best)).toBeLessThanOrEqual(24);
  expect(cleaned.length).toBe(voice.length);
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
  // Speech is held for 30 ms, and the rest is a pause.
  const quiet = mix(original, denoised, { strength: 1, pauses: 1 });
  expect([at(quiet, 16), at(quiet, 39)]).toEqual([0.5, 0]);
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

test("a short gap between words becomes quiet, and the words beside it stay", () => {
  const size = 480;
  const ones = new Float32Array(45 * size).fill(1);
  // 150 ms between two words.
  const speech = Float32Array.from({ length: 45 }, (_, piece) => (piece >= 15 && piece < 30 ? 0 : 1));
  const mixed = mix(ones, { cleaned: ones, speech, size }, { strength: 1, pauses: 1 });
  expect(mixed[22 * size]).toBe(0);
  expect(mixed.subarray(0, 17 * size).every((sample) => sample === 1)).toBe(true);
  expect(mixed.subarray(28 * size).every((sample) => sample === 1)).toBe(true);
});

test("a long recording is cleaned in parts, which fit together and into a call", async () => {
  for (const seconds of [0.5, 5, 5.01, 12.4]) {
    const samples = Float32Array.from({ length: Math.round(seconds * NOISE_RATE) }, (_, at) => Math.sin(at / 50) / 2);
    const lengths: number[] = [];
    const whole = await inParts(samples, async (part) => {
      lengths.push(part.length);
      // The model does not know the noise yet, and leaves out the end. Nothing of that may be used.
      const made = part.map((sample, at) => (at < NOISE_RATE / 2 && lengths.length > 1 ? 1 : sample / 2));
      return made.subarray(0, seconds < 5 || part.length < 5 * NOISE_RATE ? made.length : made.length - 480);
    });
    expect(whole.length).toBe(samples.length);
    const end = whole.length - 480;
    expect(whole.subarray(0, end).every((sample, at) => Math.abs(sample - samples[at]! / 2) < 1e-6)).toBe(true);
    expect(lengths.length).toBe(Math.ceil(seconds / 5));
    expect(Math.max(...lengths) * 2 * (4 / 3)).toBeLessThan(1_000_000);
  }
});
