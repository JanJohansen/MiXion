import { join } from "node:path";
import { createHub } from "@mixion/sdk";
import { offerAgents } from "./agents";
import { offerAsk } from "./ask";
import { type FolderSetting, offerFiles } from "./files";
import { startManager } from "./manager";

const { folders = {} } = JSON.parse(process.env.MIXION_SETTINGS ?? "{}") as { folders?: Record<string, FolderSetting> };
const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-chat",
  name: process.env.MIXION_NAME ?? "Chat",
  key: process.env.MIXION_KEY,
  wants: {
    share: ["Agent", "Session", "SessionManager", "Instructions", "Skill", "AgentFiles", "AskAgent"],
    read: ["Harness", "Agent", "Session", "McpClient"],
    use: ["Harness", "Session"],
    act: ["Harness"],
    create: ["Harness"],
    system: true,
  },
});
const data = process.env.MIXION_DATA ?? join(import.meta.dir, "../data");
await offerFiles(hub, { data, folders });
await offerAgents(hub);
const manager = await startManager(hub, { folder: join(data, "sessions") });
await offerAsk(hub, manager);
