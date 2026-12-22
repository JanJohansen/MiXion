import { createHub } from "@mixion/sdk";
import { startConnector } from "./connector";

const { url, token, ...include } = JSON.parse(process.env.MIXION_SETTINGS ?? "{}");
if (!url || !token) throw new Error("The address and the access token are missing in the settings");

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-homeassistant",
  name: process.env.MIXION_NAME ?? "Home Assistant",
  key: process.env.MIXION_KEY,
  wants: { share: ["homeassistant.*", "Lamp", "Switchable", "TemperatureSensor", "VideoSource"] },
});
await startConnector(hub, { url, token, include });
