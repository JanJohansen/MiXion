// Pretends to be the program with a model. Speech is a list of numbers, one for each letter.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { serveWork } from "../src/worker-side";

const [, , wish = ""] = process.argv;
if (wish === "broken") {
  console.error("The file is damaged");
  process.exit(3);
}
if (wish === "slow") await Bun.sleep(400);
console.error("Loading");

serveWork({
  async hear({ sampleRate, samples }) {
    if (samples.length === 1) throw new Error("Too short");
    return ` ${sampleRate} ${[...samples].map((sample) => Math.round(sample * 32_768)).join(" ")} `;
  },
  async clean({ sampleRate, samples }) {
    if (samples.length === 1) throw new Error("Too short");
    return { sampleRate, samples: samples.map((sample) => sample / 2) };
  },
  async speak(text, voice, onSound, isStopped) {
    if (text === "crash") process.exit(1);
    if (text === "fail") throw new Error("It cannot say this");
    const about = voice && `${voice.text}|${JSON.stringify(voice.settings)}|${existsSync(`${voice.keep}.kept`) ? "kept" : "new"}`;
    for (const letter of text + (about ?? "")) {
      if (isStopped()) break;
      if (text.startsWith("slowly")) await Bun.sleep(30);
      onSound(Float32Array.of(letter.codePointAt(0)! / 32_767 + 1e-6), 8000);
    }
    if (text.startsWith("slowly") && voice) writeFileSync(`${voice.keep}.stopped`, String(isStopped()));
  },
  async learn(voice) {
    writeFileSync(`${voice.keep}.kept`, readFileSync(voice.sample));
  },
});
