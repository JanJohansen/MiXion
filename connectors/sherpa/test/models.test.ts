import { expect, test } from "bun:test";
import { sizeOf } from "@mixion/speech/download";
import { PARAKEET, POCKET } from "../models";

test("the real models come from one version that cannot change", () => {
  for (const { from, files } of [PARAKEET, POCKET]) {
    expect(from).toMatch(/^https:\/\/huggingface\.co\/.+\/resolve\/[0-9a-f]{40}$/);
    for (const { sha256, size } of files) {
      expect(sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(size).toBeGreaterThan(0);
    }
  }
  expect(sizeOf(PARAKEET)).toBe("661 MB");
  expect(sizeOf(POCKET)).toBe("200 MB");
});
