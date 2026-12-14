// Runs the `detect` file of a plugin, and sends what it finds to the Host: bun run-detect.ts <file>

import { pathToFileURL } from "node:url";

// The Host has stopped, or was killed.
process.stdin.on("end", () => process.exit(0)).resume();

let answer: { found: unknown } | { problem: string };
try {
  const { default: detect } = await import(pathToFileURL(process.argv[2]!).href);
  if (typeof detect !== "function") throw new Error('The file must have a function as "export default"');
  answer = { found: await detect(JSON.parse(process.env.MIXION_SETTINGS ?? "{}")) };
} catch (error) {
  answer = { problem: error instanceof Error ? error.message : String(error) };
}
process.send!(answer, undefined, undefined, () => process.exit(0));
