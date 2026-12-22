// The program that has DPDFNet, and removes noise: bun clean.ts <folder> <threads>

import { join } from "node:path";
import { serveWork } from "@mixion/speech/worker";
// @ts-expect-error It has no types.
import sherpa from "sherpa-onnx-node";

const [, , folder = "", threads = "4"] = process.argv;
const denoiser = new sherpa.OfflineSpeechDenoiser({
  model: { dpdfnet: { model: join(folder, "onnx/dpdfnet8_48khz_hr.onnx") }, numThreads: Number(threads), provider: "cpu" },
});

async function clean(audio: { sampleRate: number; samples: Float32Array }): Promise<{ sampleRate: number; samples: Float32Array }> {
  const { sampleRate, samples } = denoiser.run({ ...audio, enableExternalBuffer: false });
  return { sampleRate, samples };
}
serveWork({ clean });
