import { offerHarness } from "@mixion/agent";
import { createHub } from "@mixion/sdk";
import { basic } from "./basic";

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-basic",
  name: process.env.MIXION_NAME ?? "Basic",
  key: process.env.MIXION_KEY,
  wants: { share: ["basic.*", "Harness"], read: ["Agent", "ModelProvider", "Session", "SessionManager"], use: ["ModelProvider", "SessionManager"] },
});
await offerHarness(hub, { name: "Basic", type: "basic.Harness", program: basic });
