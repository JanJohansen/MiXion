// Pretends to be Kyutai's program. Its sound tells what it was asked for, one sample for each letter.

import { readFileSync, writeFileSync } from "node:fs";
import { writeWav } from "@mixion/speech";

const [, , command, ...rest] = process.argv;
const option = (name: string) => rest[rest.indexOf(name) + 1]!;

if (command === "export-voice") {
  const [sample, to] = rest.slice(-2) as [string, string];
  const bytes = readFileSync(sample);
  if (bytes.length < 60) {
    console.error("INFO: Reading\nERROR: the sample is too short");
    process.exit(1);
  }
  writeFileSync(to, `voice of ${bytes.length}`);
  process.exit();
}

/** By their address, as the real one does. */
const voices = new Map<string, string>();
const server = Bun.serve({
  hostname: option("--host"),
  port: Number(option("--port")),
  async fetch(request) {
    const form = await request.formData();
    const text = form.get("text") as string;
    const url = form.get("voice_url") as string | null;
    if (text === "crash") {
      console.error("ERROR: out of memory");
      process.exit(7);
    }
    if (text === "fail") return new Response("", { status: 500 });
    let voice = "own";
    if (url) {
      if (!voices.has(url)) {
        const answer = await fetch(url);
        if (!answer.ok) return new Response("", { status: 500 });
        voices.set(url, `${await answer.text()}, ${voices.size + 1}`);
      }
      voice = voices.get(url)!;
    }
    const samples = Int16Array.from(`${text}|${voice}`, (letter) => letter.codePointAt(0)!);
    const wav = writeWav({ sampleRate: 24_000, channels: 1, samples });
    return new Response(
      new ReadableStream({
        async start(output) {
          // In pieces that fit nothing.
          for (let at = 0; at < wav.length; at += 31) {
            output.enqueue(wav.subarray(at, at + 31));
            await Bun.sleep(1);
          }
          output.close();
        },
      }),
    );
  },
});
console.error("INFO: Loading");
console.log(`INFO: Server running on http://127.0.0.1:${server.port} (Press CTRL+C to quit)`);
