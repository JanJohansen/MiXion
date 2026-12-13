import { mixion } from "@mixion/sdk/vue";
import { createApp } from "vue";
import { connectBrowser } from "@mixion/ui/connect";
import { listsKey } from "@mixion/ui/lists";
import App from "./App.vue";
import { createStore, storeKey } from "./store";

const hub = await connectBrowser();
const store = createStore(hub);
createApp(App).use(mixion(hub)).provide(storeKey, store).provide(listsKey, store.lists).mount(document.body);
