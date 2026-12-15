// The program that has Parakeet, and writes what it hears: bun hear.ts <folder> <threads>

import { join } from "node:path";
import { serveWork } from "@mixion/speech/worker";
// @ts-expect-error It has no types.
import sherpa from "sherpa-onnx-node";

const [, , folder = "", threads = "4"] = process.argv;
const file = (name: string) => join(folder, name);

const recognizer = await sherpa.OfflineRecognizer.createAsync({
  featConfig: { sampleRate: 16_000, featureDim: 80 },
  modelConfig: {
    transducer: { encoder: file("encoder.int8.onnx"), decoder: file("decoder.int8.onnx"), joiner: file("joiner.int8.onnx") },
    tokens: file("tokens.txt"),
    numThreads: Number(threads),
    provider: "cpu",
    modelType: "nemo_transducer",
  },
});

async function hear(speech: { sampleRate: number; samples: Float32Array }): Promise<string> {
  const stream = recognizer.createStream();
  stream.acceptWaveform(speech); // It converts to the rate that it needs.
  const result = await recognizer.decodeAsync(stream);
  return (result ?? recognizer.getResult(stream)).text;
}
// The first time is slower.
await hear({ sampleRate: 16_000, samples: new Float32Array(16_000) });
serveWork({ hear });
