// Pretended models for speech, for talk.mjs: whatever is said, the text in a file was heard, and
// everything is read aloud as a tone.
//
//   bun scripts/agentScripts/speech.ts <folder>     the text is in heard.txt there
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHub } from "../../packages/sdk/src";
import { serveModel } from "../../packages/speech/src";
import { serveWork } from "../../packages/speech/src/worker-side";

const [, , folder = "", isWorker] = process.argv;
const RATE = 24_000;
if (isWorker) {
  serveWork({
    hear: async () => readFileSync(join(folder, "heard.txt"), "utf8").trim(),
    async speak(text, _, onSound) {
      const samples = Float32Array.from({ length: RATE * Math.min(3, text.length / 15) }, (_, at) => Math.sin((2 * Math.PI * 330 * at) / RATE) / 8);
      onSound(samples, RATE);
    },
  });
} else {
  const hub = createHub({
    url: process.env.MIXION_URL ?? "",
    uid: "example-speech",
    name: "Pretended speech",
    wants: { share: ["SpeechToTextModel", "TextToSpeechModel"] },
  });
  for (const [key, type] of [["ear", "SpeechToTextModel@1"], ["mouth", "TextToSpeechModel@1"]] as const) {
    await serveModel(hub, {
      type,
      key,
      name: `Pretended ${key}`,
      runsOn: "processor",
      priority: 50,
      command: () => [process.execPath, import.meta.path, folder, "work"],
      data: join(folder, key),
      install: { needs: "nothing", isThere: () => true, run: async () => {} },
    });
  }
  console.log("Both are shared");
}
