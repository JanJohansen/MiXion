import { mixion } from "@mixion/sdk/vue";
import { connectBrowser } from "@mixion/ui/connect";
import { listsKey } from "@mixion/ui/lists";
import { createApp } from "vue";
import App from "./App.vue";
import { followLook } from "./colours";
import { createStore, storeKey } from "./store";

followLook();
const hub = await connectBrowser();
const store = createStore(hub);
createApp(App).use(mixion(hub)).provide(storeKey, store).provide(listsKey, store.lists).mount(document.body);
