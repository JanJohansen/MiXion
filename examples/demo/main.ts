// Two components that know nothing about each other: LampCard shares a lamp, and Switches
// controls everything that can be switched.
//
//   bun run demo                                the hub is in the page
//   http://localhost:5173/?hub=ws://127.0.0.1:7420    the same components, through a real hub

import { createHub } from "@mixion/sdk";
import { mixion } from "@mixion/sdk/vue";
import { createApp } from "vue";
import App from "./App.vue";

const url = new URLSearchParams(location.search).get("hub");
const hub = createHub(url ? {
        url,
        name: "Demo page",
        wants: { share: ["Lamp"], read: ["Switchable"], control: ["Switchable"] },
      } : {});
createApp(App).use(mixion(hub)).mount(document.body);
