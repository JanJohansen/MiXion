// Runs the `server` part of a plugin: bun run-plugin.ts <file>
// The Host starts this in a process of its own for each plugin.

import { pathToFileURL } from "node:url";

// The Host has stopped, or was killed.
process.stdin.on("end", () => process.exit(0)).resume();

await import(pathToFileURL(process.argv[2]!).href);
