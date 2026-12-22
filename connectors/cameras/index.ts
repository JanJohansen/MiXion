import { createHub } from "@mixion/sdk";
import { startConnector } from "./connector";

const { cameras = {} } = JSON.parse(process.env.MIXION_SETTINGS ?? "{}");

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-cameras",
  name: process.env.MIXION_NAME ?? "Cameras",
  key: process.env.MIXION_KEY,
  wants: { share: ["cameras.*", "VideoSource", "AudioSource"] },
});
await startConnector(hub, cameras);
