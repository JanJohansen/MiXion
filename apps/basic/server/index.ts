import { join } from "node:path";
import { offerSessions } from "@mixion/agent";
import { createHub } from "@mixion/sdk";
import { basic } from "./basic";

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-basic",
  name: process.env.MIXION_NAME ?? "Basic",
  key: process.env.MIXION_KEY,
  wants: { share: ["basic.*", "Session", "Harness"], read: ["Agent", "ModelProvider"], control: ["ModelProvider"] },
});
const folder = process.env.MIXION_DATA ?? join(import.meta.dir, "../data");
await offerSessions(hub, { name: "Basic", type: "basic.Session", program: basic, folder });
