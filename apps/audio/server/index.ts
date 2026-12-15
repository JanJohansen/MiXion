import { join } from "node:path";
import { createHub } from "@mixion/sdk";
import { startServer } from "./server";

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-audio",
  name: process.env.MIXION_NAME ?? "Audio",
  key: process.env.MIXION_KEY,
  wants: {
    share: ["Voice", "Voices", "SpeechToText", "TextToSpeech"],
    read: ["SpeechModel", "AudioStation"],
    control: ["SpeechModel"],
  },
});
await startServer(hub, process.env.MIXION_DATA ?? join(import.meta.dir, "../data"));
