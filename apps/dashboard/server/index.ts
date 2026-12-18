import { createHub } from "@mixion/sdk";
import { offerDashboards } from "./dashboards";
import { startScenes } from "./scenes";

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-dashboard",
  name: process.env.MIXION_NAME ?? "Dashboards",
  key: process.env.MIXION_KEY,
  wants: { share: ["Dashboard", "Scenes", "ScenesMaker"], read: ["*"], control: ["*"] },
});
await Promise.all([offerDashboards(hub), startScenes(hub)]);
