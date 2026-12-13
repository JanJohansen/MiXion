import { createHub } from "@mixion/sdk";
import { startConnector } from "./connector";

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-energinet",
  name: process.env.MIXION_NAME ?? "Energinet",
  key: process.env.MIXION_KEY,
  wants: { share: ["energinet.*"] },
});
await startConnector(hub);
console.log("Prices, CO₂ and the power system are shared");
