// Finds plugins and reads what they contain (DESIGN 14.1).

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { parsePermissions, type Permissions } from "@mixion/core";
import { type About, aboutOf, text } from "./about";
import { isIconName } from "./icons";
import { parseSettings, type Setting } from "./settings";

/** The plugin format that this Host understands. */
const API_VERSION = 1;

/** Our own apps and node types. They need no approval. */
const OWN_FOLDERS = ["apps", "node-types"];
/** They contact other systems, so somebody must want them first, also those that come with MiXion. */
const OTHER_FOLDERS = ["connectors", "plugins"];
export const FOLDERS = [...OWN_FOLDERS, ...OTHER_FOLDERS];

export interface Plugin {
  /** The name of its folder, which is also a part of its address: /apps/explorer/ */
  id: string;
  title: string;
  folder: string;
  /** True for our own apps and node types, which need no approval. */
  isOwn: boolean;
  about: About;
  /** A picture in the plugin, or the name of one that MiXion has, such as "flow-arrow". */
  icon?: string;
  /** What its background program wants to do. */
  permissions: Permissions;
  /** What its background program must be told. */
  settings: Record<string, Setting>;
  /** A file that finds values for the settings. */
  detect?: string;
  /** The background program. */
  server?: string;
  /** The folder with the finished web app. */
  web?: string;
  /** A file with node types, which run in the flow server. */
  nodeTypes?: string;
  /** A file with the looks of its nodes, which run in the pages that show them. */
  controls?: string;
  /** Its program runs the node types of all plugins, so it restarts when they change. */
  usesNodeTypes: boolean;
  /** Set if the web app can be built with `bun run build`. */
  canBuild: boolean;
}

/** Problems with one plugin are reported, and do not prevent the others from working. */
export function findPlugins(root: string, onProblem: (text: string) => void): Plugin[] {
  const plugins = new Map<string, Plugin>();
  for (const parent of FOLDERS) {
    if (!existsSync(join(root, parent))) continue;
    for (const id of readdirSync(join(root, parent))) {
      if (id.startsWith(".")) continue;
      const folder = join(root, parent, id);
      if (!existsSync(join(folder, "package.json"))) continue;
      try {
        const found = readPlugin(id, folder);
        if (!found) continue;
        const plugin = { ...found, isOwn: OWN_FOLDERS.includes(parent) };
        if (plugins.has(id)) throw new Error("there is another plugin with this name");
        plugins.set(id, plugin);
      } catch (error) {
        onProblem(`The plugin in ${parent}/${id} is not used: ${(error as Error).message}`);
      }
    }
  }
  return [...plugins.values()];
}

/** Null if the folder does not contain a plugin. */
export function readPlugin(id: string, folder: string): Omit<Plugin, "isOwn"> | null {
  const manifest = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const { mixion } = manifest;
  if (mixion === undefined) return null; // Not a plugin, or not yet.
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    throw new Error("the name of its folder must be lower-case letters, digits and -");
  }
  if (mixion.api !== API_VERSION) {
    throw new Error(`it needs plugin format ${mixion.api}, and this Host has ${API_VERSION}`);
  }
  const path = (key: "server" | "detect" | "web" | "nodeTypes" | "controls" | "icon") => {
    if (mixion[key] === undefined) return {};
    const full = resolve(folder, String(mixion[key]));
    if (!full.startsWith(folder + sep)) throw new Error(`"${key}" is outside the plugin`);
    return { [key]: full };
  };
  const settings = parseSettings(mixion.settings);
  if (Object.keys(settings).length > 0 && mixion.server === undefined) {
    throw new Error('it has settings, but no "server" that can use them');
  }
  if (Object.keys(settings).length === 0 && mixion.detect !== undefined) {
    throw new Error('it has "detect", but no settings that it can find values for');
  }
  return {
    id,
    folder,
    title: text(mixion.title) || id,
    about: aboutOf(manifest),
    permissions: parsePermissions(mixion.permissions ?? {}),
    settings,
    usesNodeTypes: mixion.usesNodeTypes === true,
    canBuild: manifest.scripts?.build !== undefined,
    ...path("server"),
    ...path("detect"),
    ...path("web"),
    ...path("nodeTypes"),
    ...path("controls"),
    ...(isIconName(mixion.icon) ? { icon: mixion.icon } : path("icon")),
  };
}

/** True if the web app has not been built, or something has changed since. */
export function needsBuild(plugin: Plugin, sharedFolders: string[]): boolean {
  if (!plugin.web || !plugin.canBuild) return false;
  const result = join(plugin.web, "index.html");
  if (!existsSync(result)) return true;
  const builtAt = statSync(result).mtimeMs;
  return [plugin.folder, ...sharedFolders].some((folder) => newestIn(folder, plugin.web!) > builtAt);
}

/** When something in a folder was last changed, in milliseconds. */
export function newestIn(folder: string, except: string): number {
  if (!existsSync(folder)) return 0;
  let newest = 0;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.name === "node_modules" || entry.name.startsWith(".") || path === except) continue;
    const time = entry.isDirectory() ? newestIn(path, except) : statSync(path).mtimeMs;
    newest = Math.max(newest, time);
  }
  return newest;
}
