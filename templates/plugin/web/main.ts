import { createHub, findHub } from "@mixion/sdk";
import { mixion } from "@mixion/sdk/vue";
import { createApp } from "vue";
import App from "./App.vue";

const hub = createHub({
  url: await findHub(),
  name: "Example page",
  wants: { read: ["example.*"], control: ["example.*"] },
});
createApp(App).use(mixion(hub)).mount(document.body);
