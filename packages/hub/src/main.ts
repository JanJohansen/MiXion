// Starts a hub: bun packages/hub/src/main.ts [--port 7420] [--data data]

import { join } from "node:path";
import { parseArgs } from "node:util";
import { startHub } from "./server";

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "7420" },
    data: { type: "string", default: "data" },
  },
});

const hub = startHub({ port: Number(values.port), file: join(values.data, "hub.sqlite") });
console.log(`Hub: ${hub.url}`);

const stop = async () => {
  await hub.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
// Started by another program: stop together with it, also if it was killed.
if (process.env.MIXION_STOP_WITH_STDIN) process.stdin.on("end", stop).resume();
