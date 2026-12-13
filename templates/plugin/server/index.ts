// The Host gives the address of the hub and the identity. They can also be set by hand, to run
// this program on another machine.

import { createHub } from "@mixion/sdk";
import { shareCounter } from "./counter";

const hub = createHub({
  url: process.env.MIXION_URL ?? "ws://127.0.0.1:7420",
  uid: process.env.MIXION_UID ?? "plugin-example",
  name: process.env.MIXION_NAME ?? "Example",
});
await shareCounter(hub);
console.log("The counter is shared");
