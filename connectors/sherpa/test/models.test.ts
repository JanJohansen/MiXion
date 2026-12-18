import { expect, test } from "bun:test";
import { sizeOf } from "@mixion/speech/download";
import { DPDFNET, PARAKEET, POCKET } from "../models";
import { startWithSilence } from "../silence";

test("the real models come from one version that cannot change", () => {
  for (const { from, files } of [PARAKEET, POCKET, DPDFNET]) {
    expect(from).toMatch(/^https:\/\/huggingface\.co\/.+\/resolve\/[0-9a-f]{40}$/);
    for (const { sha256, size } of files) {
      expect(sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(size).toBeGreaterThan(0);
    }
  }
  expect(sizeOf(PARAKEET)).toBe("661 MB");
  expect(sizeOf(POCKET)).toBe("200 MB");
  expect(sizeOf(DPDFNET)).toBe("15 MB");
});

test("a sample for Pocket has 350 ms before its first word, however it begins", () => {
  const sampleRate = 1000;
  for (const before of [0, 20, 100, 900]) {
    const samples = Float32Array.from({ length: before + 1000 }, (_, at) => (at < before ? 0.001 : at % 2 ? 0.5 : -0.5));
    const made = startWithSilence({ samples, sampleRate });
    expect(made.samples.findIndex((sample) => Math.abs(sample) > 0.4)).toBeWithin(350, 356);
    expect(made.samples.length).toBe(1350);
    // Most of it is quite silent.
    expect(made.samples.subarray(0, 320).every((sample) => sample === 0)).toBe(true);
    expect(made.samples.at(-1)).toBe(samples.at(-1)!);
  }
  // A click is not a word, and without any speech nothing is changed.
  const click = Float32Array.from({ length: 1000 }, (_, at) => (at === 5 ? 1 : 0));
  expect(startWithSilence({ samples: click, sampleRate }).samples).toBe(click);
});
