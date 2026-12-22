import { join, resolve } from "node:path";
import { createHub } from "@mixion/sdk";
import { startConnector } from "./connector";

const { folder = "", threads = 4 } = JSON.parse(process.env.MIXION_SETTINGS ?? "{}");
const data = process.env.MIXION_DATA ?? join(import.meta.dir, "data");

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-sherpa",
  name: process.env.MIXION_NAME ?? "Speech on the processor",
  key: process.env.MIXION_KEY,
  wants: { share: ["SpeechToTextModel", "TextToSpeechModel", "NoiseSuppressionModel"] },
});
await startConnector(hub, { folder: folder.trim() ? resolve(folder.trim()) : join(data, "models"), data, threads });
