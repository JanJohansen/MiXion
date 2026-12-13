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

const hub = start();
console.log(`Hub: ${hub.url}`);

function start() {
  try {
    return startHub({ port: Number(values.port), file: join(values.data, "hub.sqlite") });
  } catch (error) {
    if ((error as { code?: string }).code !== "EADDRINUSE") throw error;
    console.error(`Port ${values.port} is in use. Is MiXion running already?`);
    process.exit(2);
  }
}

const stop = async () => {
  await hub.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
// Started by another program: stop together with it, also if it was killed.
if (process.env.MIXION_STOP_WITH_STDIN) process.stdin.on("end", stop).resume();
