// Starts a hub: bun packages/hub/src/main.ts [--port 7420] [--data data] [--setup]
//
// To be reachable from other machines, it needs a name and a certificate for it:
//   --hostname hub.home.example.com --cert cert.pem --key key.pem [--network-port 7421]
// --hostname can be given several times.

import { join } from "node:path";
import { parseArgs } from "node:util";
import { NOTHING } from "@mixion/core";
import { startHub } from "./server";
import { OldDataError } from "./store";

/** The Host gives plugins their keys, and shares itself. */
const HOST_PERMISSIONS = { ...NOTHING, share: ["mixion.Host", "Plugins", "Network"], admin: true };

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "7420" },
    data: { type: "string", default: "data" },
    setup: { type: "boolean", default: false },
    hostname: { type: "string", multiple: true },
    "network-port": { type: "string", default: "7421" },
    cert: { type: "string" },
    key: { type: "string" },
  },
});

const hub = start();
console.log(`Hub: ${[hub.url, hub.networkUrl].filter(Boolean).join(" and ")}`);

function start() {
  try {
    const { hostname: hostnames, cert: certFile, key: keyFile, setup } = values;
    if ([hostnames, certFile, keyFile].some(Boolean) && !(hostnames && certFile && keyFile)) {
      throw new Error("--hostname, --cert and --key must be given together");
    }
    // The program that starts the hub and the Host gives both of them the same key.
    const hostKey = process.env.MIXION_HOST_KEY;
    return startHub({
      port: Number(values.port),
      file: join(values.data, "hub.sqlite"),
      setup,
      ...(hostKey && { trusted: [{ uid: "host", key: hostKey, permissions: HOST_PERMISSIONS }] }),
      ...(hostnames &&
        certFile &&
        keyFile && {
          network: { hostnames, certFile, keyFile, port: Number(values["network-port"]), announce: true },
        }),
      onSetupCode: (code) =>
        console.log(`\nTo become the administrator, open MiXion in a browser and enter this setup code: ${code}\n`),
    });
  } catch (error) {
    // The Host does not start a hub again that has ended with 2.
    if (error instanceof OldDataError) {
      console.error(error.message);
      process.exit(2);
    }
    if ((error as { code?: string }).code !== "EADDRINUSE") throw error;
    console.error(`Port ${values.port} or ${values["network-port"]} is in use. Is MiXion running already?`);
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
