// What is shown is a part of the address, so it can be bookmarked: #/object/hub/hub

import { ref } from "vue";

export type Section = "object" | "type" | "offer" | "link" | "plugin" | "device";

export interface Route {
  section: Section;
  id: string;
}

const SECTIONS: Section[] = ["object", "type", "offer", "link", "plugin", "device"];

export function parseRoute(hash: string): Route {
  const [, name = "", id = ""] = /^#\/([a-z]+)(?:\/(.*))?$/.exec(hash) ?? [];
  const section = SECTIONS.find((item) => item === name) ?? "object";
  try {
    return { section, id: decodeURIComponent(id) };
  } catch {
    return { section, id: "" };
  }
}

export function routeTo(section: Section, id = ""): string {
  const path = encodeURIComponent(id).replaceAll("%2F", "/").replaceAll("%40", "@");
  return id ? `#/${section}/${path}` : `#/${section}`;
}

export const route = ref(parseRoute(typeof location === "undefined" ? "" : location.hash));
if (typeof window !== "undefined") {
  window.addEventListener("hashchange", () => (route.value = parseRoute(location.hash)));
}
