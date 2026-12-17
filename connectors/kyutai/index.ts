import { join } from "node:path";
import { createHub } from "@mixion/sdk";
import { startConnector } from "./connector";

const { token = "" } = JSON.parse(process.env.MIXION_SETTINGS ?? "{}");

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-kyutai",
  name: process.env.MIXION_NAME ?? "Pocket by Kyutai",
  key: process.env.MIXION_KEY,
  wants: { share: ["TextToSpeechModel"] },
});
await startConnector(hub, { token: token.trim(), data: process.env.MIXION_DATA ?? join(import.meta.dir, "data") });
