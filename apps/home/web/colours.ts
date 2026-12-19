// What is around the page when MiXion is installed as an app has the same look as the page (DESIGN 14.2).

import { theme } from "@mixion/ui/frame";
import { watchEffect } from "vue";

/**
 * Android takes the colour of the bar at the bottom from the manifest, which can have only one. So there are
 * two of them, and the app gets the one that fits when it is installed. The bar at the top follows the page.
 */
const LOOKS = {
  light: { manifest: "manifest.webmanifest", bar: "#ebeef3" },
  dark: { manifest: "manifest-dark.webmanifest", bar: "#101216" },
};

export function followLook(): void {
  const machine = matchMedia("(prefers-color-scheme: dark)");
  const manifest = document.querySelector<HTMLLinkElement>("link[rel=manifest]")!;
  const colour = document.querySelector<HTMLMetaElement>("meta[name=theme-color]")!;
  const show = () => {
    const isDark = theme.value === "system" ? machine.matches : theme.value === "dark";
    const look = LOOKS[isDark ? "dark" : "light"];
    manifest.href = look.manifest;
    colour.content = look.bar;
  };
  watchEffect(show);
  machine.addEventListener("change", show);
}
