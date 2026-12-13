import { createHub, findHub } from "@mixion/sdk";
import { mixion } from "@mixion/sdk/vue";
import { createApp } from "vue";
import { listsKey } from "@mixion/ui/lists";
import App from "./App.vue";
import { createStore, storeKey } from "./store";

// So that an administrator can tell the browsers apart.
const system = /Android|iPhone|iPad|Windows|Mac|Linux/.exec(navigator.userAgent)?.[0];

const hub = createHub({
  url: await findHub(),
  name: system ? `Explorer on ${system}` : "Explorer",
  wants: { read: ["*"], control: ["*"], create: ["*"] },
});
const store = createStore(hub);
createApp(App).use(mixion(hub)).provide(storeKey, store).provide(listsKey, store.lists).mount(document.body);
