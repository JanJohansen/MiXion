import { mixion } from "@mixion/sdk/vue";
import { connectBrowser } from "@mixion/ui/connect";
import { createControls } from "@mixion/ui/controls";
import { listsKey } from "@mixion/ui/lists";
import { createApp } from "vue";
import App from "./App.vue";
import { createStore, storeKey } from "./store";

const hub = await connectBrowser();
const controls = createControls();
controls.start();
const store = createStore(hub, controls);
createApp(App).use(mixion(hub)).provide(storeKey, store).provide(listsKey, store.lists).mount(document.body);
