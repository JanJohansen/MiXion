import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // the app is served from /apps/<name>/
  plugins: [vue()],
  resolve: { dedupe: ["vue"] }, // the SDK must use the same copy of Vue
});
