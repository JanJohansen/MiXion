import { join } from "node:path";
import { createHub } from "@mixion/sdk";
import { startRecorder } from "./recorder";

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-recorder",
  name: process.env.MIXION_NAME ?? "Recorder",
  key: process.env.MIXION_KEY,
  wants: { share: ["Recorder"], read: ["*"], record: true },
});
const recorder = await startRecorder(hub, { file: join(process.env.MIXION_DATA ?? "data", "history.sqlite") });
process.on("exit", () => recorder.close());
