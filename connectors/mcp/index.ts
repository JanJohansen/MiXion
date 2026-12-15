import { join } from "node:path";
import { createHub } from "@mixion/sdk";
import { startConnector } from "./connector";

const { port = 7440 } = JSON.parse(process.env.MIXION_SETTINGS ?? "{}") as { port?: number };

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-mcp",
  name: process.env.MIXION_NAME ?? "Outside agents",
  key: process.env.MIXION_KEY,
  wants: { share: ["OutsideAgent"], read: ["*"], control: ["*"] },
});
await startConnector(hub, { folder: process.env.MIXION_DATA ?? join(import.meta.dir, "data"), port });
