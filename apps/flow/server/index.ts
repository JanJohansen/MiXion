// The Host gives the address of the hub, the identity, a folder and the packages of operators.

import { createHub } from "@mixion/sdk";
import { loadOperators, startFlowServer } from "./server";

// A mistake in one operator must not stop the others.
process.on("uncaughtException", (error) => console.error(`An operator failed: ${error.stack}`));
process.on("unhandledRejection", (error) => console.error(`An operator failed: ${(error as Error)?.stack ?? error}`));

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-flow",
  name: process.env.MIXION_NAME ?? "Flow",
  key: process.env.MIXION_KEY,
  wants: { share: ["*", "Functions"], read: ["*"], control: ["*"], edit: ["*"], create: ["*"] },
});
const operators = await loadOperators(JSON.parse(process.env.MIXION_OPERATORS ?? "[]"), console.error);
const server = await startFlowServer(hub, { folder: process.env.MIXION_DATA ?? "data", operators });
process.on("exit", () => server.close());
console.log(`Ready, with ${operators.length} operators`);
