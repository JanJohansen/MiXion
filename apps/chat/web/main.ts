import { mixion } from "@mixion/sdk/vue";
import { connectBrowser } from "@mixion/ui/connect";
import { createLists, listsKey } from "@mixion/ui/lists";
import { createApp } from "vue";
import App from "./App.vue";

const hub = await connectBrowser();
const lists = createLists(hub, { urlOf: (id) => `../explorer/#/object/${id}` });
createApp(App).use(mixion(hub)).provide(listsKey, lists).mount(document.body);
