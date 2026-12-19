import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // served from /apps/home/
  plugins: [vue()],
  resolve: { dedupe: ["vue"] },
  // While developing, the Host still tells where the hub is.
  server: { proxy: { "/mixion.json": "http://127.0.0.1:7400", "/certificate.json": "http://127.0.0.1:7400", "/apps": "http://127.0.0.1:7400" } },
});
