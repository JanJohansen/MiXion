import { createHub, findHub } from "@mixion/sdk";
import { mixion } from "@mixion/sdk/vue";
import { createApp } from "vue";
import App from "./App.vue";

const hub = createHub({ url: await findHub(), name: "Example page" });
createApp(App).use(mixion(hub)).mount(document.body);
