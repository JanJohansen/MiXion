import { createHub } from "@mixion/sdk";
import { offerAgents } from "./agents";
import { startManager } from "./manager";

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-chat",
  name: process.env.MIXION_NAME ?? "Chat",
  key: process.env.MIXION_KEY,
  wants: {
    share: ["Agent", "SessionManager"],
    read: ["Harness", "Agent", "Session"],
    control: ["Session"],
    create: ["Session"],
    system: true,
  },
});
await offerAgents(hub);
await startManager(hub);
