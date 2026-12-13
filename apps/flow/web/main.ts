import { createHub, findHub } from "@mixion/sdk";
import { mixion } from "@mixion/sdk/vue";
import { listsKey } from "@mixion/ui/lists";
import { createApp } from "vue";
import App from "./App.vue";
import { createStore, storeKey } from "./store";

// So that an administrator can tell the browsers apart.
const system = /Android|iPhone|iPad|Windows|Mac|Linux/.exec(navigator.userAgent)?.[0];

const hub = createHub({
  url: await findHub(),
  name: system ? `Flow editor on ${system}` : "Flow editor",
  wants: { read: ["*"], control: ["*"], create: ["*"] },
});
const store = createStore(hub);
createApp(App).use(mixion(hub)).provide(storeKey, store).provide(listsKey, store.lists).mount(document.body);
