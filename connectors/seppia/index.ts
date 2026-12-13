import { createHub } from "@mixion/sdk";
import { startConnector } from "./connector";

const { model, program = "seppia", context = 0, port = 8003, options = "" } = JSON.parse(
  process.env.MIXION_SETTINGS ?? "{}",
);
if (!model) throw new Error("The model is missing in the settings");

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-seppia",
  name: process.env.MIXION_NAME ?? "Seppia",
  key: process.env.MIXION_KEY,
  wants: { share: ["seppia.*", "ModelProvider", "Switchable"] },
});
await startConnector(hub, { model, program, context, port, options });
