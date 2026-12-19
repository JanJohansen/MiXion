import { createHub } from "@mixion/sdk";
import { shareArranger } from "./arranger";
import { startDashboards } from "./dashboards";
import { startScenes } from "./scenes";

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-dashboard",
  name: process.env.MIXION_NAME ?? "Dashboards",
  key: process.env.MIXION_KEY,
  wants: { share: ["Dashboard", "Dashboards", "Scenes", "ScenesMaker"], read: ["*"], control: ["*"] },
});
await Promise.all([startDashboards(hub), startScenes(hub), shareArranger(hub)]);
