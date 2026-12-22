import { createHub } from "@mixion/sdk";
import { startConnector } from "./connector";

const { servers = {} } = JSON.parse(process.env.MIXION_SETTINGS ?? "{}");

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-models",
  name: process.env.MIXION_NAME ?? "Model providers",
  key: process.env.MIXION_KEY,
  wants: { share: ["ModelProvider"] },
});
await startConnector(hub, servers);
