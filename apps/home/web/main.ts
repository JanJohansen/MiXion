import { mixion } from "@mixion/sdk/vue";
import { connectBrowser } from "@mixion/ui/connect";
import { createApp } from "vue";
import App from "./App.vue";
import { createStore, storeKey } from "./store";

const hub = await connectBrowser();
createApp(App).use(mixion(hub)).provide(storeKey, createStore(hub)).mount(document.body);
