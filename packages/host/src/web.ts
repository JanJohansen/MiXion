// Serves the web apps of all plugins from one address: /apps/explorer/ and so on. One of them is
// the page around the others.

import { existsSync, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import type { ControlFiles } from "./controls";
import { answerIcon, iconUrl, isIconName } from "./icons";
import type { Plugin } from "./plugins";
import { answerTrust, type Trust } from "./trust";

export interface WebOptions {
  /** The address to listen on: this machine only, or the network. */
  listenOn: "127.0.0.1" | "0.0.0.0";
  port: number;
  /** The address of the hub, for pages that were opened with this name. */
  hubUrl: (name: string) => string;
  controls: ControlFiles;
  trust: () => Trust;
  tls?: { cert: string; key: string };
}

/** So that a page can tell that the Host has been restarted. */
const started = Date.now();

export function serveWeb({ listenOn, port, hubUrl, controls, trust, tls }: WebOptions, plugins: () => Plugin[]) {
  return Bun.serve({
    hostname: listenOn,
    port,
    ...(tls && { tls }),
    fetch(request) {
      const { hostname, pathname } = new URL(request.url);
      // They can be approved and turned off at any time.
      const all = plugins();
      const apps = new Map(all.filter(({ web }) => web).map((plugin) => [plugin.id, plugin]));
      if (pathname === "/") {
        return apps.has(HOME) ? Response.redirect(`/apps/${HOME}/`) : page(startPage([...apps.values()]));
      }
      // For the page around the apps. Whoever opens it may not be allowed to see the Host.
      if (pathname === "/apps.json") {
        const others = [...apps.values()].filter(({ id }) => id !== HOME);
        return Response.json({
          version: versionOf(apps.get(HOME)),
          apps: others.map((plugin) => {
            const { id, title } = plugin;
            return { id, title, icon: iconAddress(plugin), version: versionOf(plugin) };
          }),
        });
      }
      // Browsers cannot search for the hub, so web apps ask for its address here.
      if (pathname === "/mixion.json") return Response.json({ hub: hubUrl(hostname), started });
      // How other devices get to trust this address.
      const trusting = answerTrust(pathname, trust());
      if (trusting) return trusting;

      // How plugins show their own nodes, for the flow editor and the Explorer.
      if (pathname === "/controls.json") return Response.json(controls.list(all));
      const [, owner] = /^\/plugins\/([^/]+)\/controls\.js$/.exec(pathname) ?? [];
      const maker = owner && all.find(({ id, controls }) => id === owner && controls);
      if (maker) return controls.answer(maker);

      const named = answerIcon(pathname);
      if (named) return named;
      const icon = all.find((plugin) => iconAddress(plugin) === pathname)?.icon;
      if (icon) return new Response(Bun.file(icon), { headers: ICON_HEADERS });

      const [, id = "", path] = /^\/apps\/([^/]+)(\/.*)?$/.exec(pathname) ?? [];
      const app = apps.get(id);
      if (!app) return new Response("Not found", { status: 404 });
      if (path === undefined) return Response.redirect(`/apps/${id}/`);
      const file = findFile(app.web!, path);
      return file
        ? new Response(Bun.file(file), { headers: APP_HEADERS })
        : new Response("Not found", { status: 404 });
    },
  });
}

/** Changes when the app is built, so that a page that is open can see that it is old. */
function versionOf(app: Plugin | undefined): number {
  const file = app && findFile(app.web!, "/");
  return file ? statSync(file).mtimeMs : 0;
}

/** The app that shows the others. */
const HOME = "home";

const APP_HEADERS = {
  "cache-control": "no-cache",
  // Another web site could otherwise show an app and make somebody press its buttons.
  "content-security-policy": "frame-ancestors 'self'",
};

/** An SVG file can contain a program, which would have the permissions of the browser if it ran. */
const ICON_HEADERS = {
  "cache-control": "no-cache",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  "x-content-type-options": "nosniff",
};
const ICON_TYPES = [".svg", ".png", ".jpg", ".webp"];

/** Empty if the plugin has no picture that can be shown. */
export function iconAddress({ id, icon }: Plugin): string {
  if (isIconName(icon)) return iconUrl(icon);
  const isUsable = icon && ICON_TYPES.includes(extname(icon)) && existsSync(icon);
  return isUsable ? `/plugins/${id}/icon` : "";
}

/** Returns null for anything outside the folder. */
export function findFile(folder: string, path: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const file = resolve(folder, `.${decoded}`);
  if (file !== folder && !file.startsWith(folder + sep)) return null;
  // Addresses without a file name belong to the app itself, which shows the right view.
  const found = extname(file) === "" ? join(folder, "index.html") : file;
  return existsSync(found) ? found : null;
}

function page(html: string): Response {
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}

function startPage(apps: Plugin[]): string {
  const links = apps.map(({ id, title }) => `<li><a href="/apps/${id}/">${Bun.escapeHTML(title)}</a></li>`);
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MiXion</title>
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><circle cx='4' cy='8' r='3' fill='%232563eb'/><circle cx='12' cy='8' r='3' fill='%232563eb'/><path d='M4 8h8' stroke='%232563eb' stroke-width='2'/></svg>" />
<style>
  :root { color-scheme: light dark; font: 1.1rem/1.5 system-ui, sans-serif }
  body { max-width: 30rem; margin: 15vh auto; padding: 0 1rem }
  ul { list-style: none; padding: 0; display: grid; gap: .6rem }
  a { display: block; padding: .9rem 1.2rem; border: 1px solid #8885; border-radius: .6rem;
      color: inherit; text-decoration: none }
  a:hover, a:focus-visible { border-color: #3b82f6 }
</style>
<h1>MiXion</h1>
${links.length > 0 ? `<ul>${links.join("")}</ul>` : "<p>No plugin has a web app.</p>"}
`;
}
