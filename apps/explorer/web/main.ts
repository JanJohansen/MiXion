import { mixion } from "@mixion/sdk/vue";
import { createApp } from "vue";
import { connectBrowser } from "@mixion/ui/connect";
import { controlsKey, createControls } from "@mixion/ui/controls";
import { listsKey } from "@mixion/ui/lists";
import App from "./App.vue";
import { createStore, storeKey } from "./store";

const hub = await connectBrowser();
const store = createStore(hub);
const controls = createControls();
controls.start();
createApp(App).use(mixion(hub)).provide(storeKey, store).provide(listsKey, store.lists).provide(controlsKey, controls).mount(document.body);
