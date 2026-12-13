import { createHub, findHub } from "@mixion/sdk";
import { mixion } from "@mixion/sdk/vue";
import { createApp } from "vue";
import App from "./App.vue";
import { createStore, storeKey } from "./store";

const hub = createHub({ url: await findHub(), name: "Explorer" });
createApp(App).use(mixion(hub)).provide(storeKey, createStore(hub)).mount(document.body);
