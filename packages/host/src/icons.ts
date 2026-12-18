// The icons of Phosphor (https://phosphoricons.com), which are used by name (DESIGN 14.2).

import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const NAME = /^[a-z][a-z0-9-]*$/;

/** A file in a plugin begins with "./", so it is never taken for a name. */
export const isIconName = (icon: unknown): icon is string => typeof icon === "string" && NAME.test(icon);
export const iconUrl = (name: string): string => `/icons/${name}.svg`;

/** Null if they have not been installed, so that everything else still works. */
const folder = ((): string | null => {
  try {
    return join(dirname(createRequire(import.meta.url).resolve("@phosphor-icons/core")), "..", "assets");
  } catch {
    return null;
  }
})();

/** The name of each icon, with the words that it can be found by. */
let names: Promise<string> | undefined;
async function listNames(): Promise<string> {
  const { icons } = await import("@phosphor-icons/core");
  return JSON.stringify(Object.fromEntries(icons.map(({ name, tags, categories }) => [name, [...tags, ...categories].join(" ")])));
}

/** Answers for "/icons/names.json", "/icons/timer.svg" and "/icons/timer-fill.svg". Null if the address is for something else. */
export function answerIcon(pathname: string): Response | Promise<Response> | null {
  if (pathname === "/icons/names.json") {
    const headers = { "content-type": "application/json", "cache-control": "max-age=86400" };
    return (names ??= listNames()).then((list) => new Response(list, { headers }), () => new Response("Not found", { status: 404 }));
  }
  const [, name] = /^\/icons\/([a-z0-9-]+)\.svg$/.exec(pathname) ?? [];
  if (!name) return null;
  const file = folder && join(folder, name.endsWith("-fill") ? "fill" : "regular", `${name}.svg`);
  if (!file || !existsSync(file)) return new Response("Not found", { status: 404 });
  return new Response(Bun.file(file), { headers: { "cache-control": "max-age=604800" } });
}
