import { mixion } from "@mixion/sdk/vue";
import { connectBrowser } from "@mixion/ui/connect";
import { controlsKey, createControls } from "@mixion/ui/controls";
import { createLists, listsKey } from "@mixion/ui/lists";
import { createApp } from "vue";
import App from "./App.vue";

const hub = await connectBrowser();
const lists = createLists(hub, { urlOf: (id) => `../explorer/#/object/${id}` });
const controls = createControls();
controls.start();
createApp(App).use(mixion(hub)).provide(listsKey, lists).provide(controlsKey, controls).mount(document.body);
