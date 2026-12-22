// The Host gives the address of the hub, the identity, a folder and the packages of node types.

import { createHub } from "@mixion/sdk";
import { loadNodeTypes, startFlowServer } from "./server";

// A mistake in one node type must not stop the others.
process.on("uncaughtException", (error) => console.error(`A node type failed: ${error.stack}`));
process.on("unhandledRejection", (error) => console.error(`A node type failed: ${(error as Error)?.stack ?? error}`));

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-flow",
  name: process.env.MIXION_NAME ?? "Flow",
  key: process.env.MIXION_KEY,
  wants: { share: ["*", "Functions"], read: ["*"], use: ["*"], edit: ["*"], create: ["*"] },
});
const nodeTypes = await loadNodeTypes(JSON.parse(process.env.MIXION_NODE_TYPES ?? "[]"), console.error);
const server = await startFlowServer(hub, { folder: process.env.MIXION_DATA ?? "data", nodeTypes });
process.on("exit", () => server.close());
console.log(`Ready, with ${nodeTypes.length} node types`);
