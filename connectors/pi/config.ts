// Pi's own configuration: a folder with its normal files.

import { type Dirent, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { DefaultResourceLoader, SettingsManager } from "@earendil-works/pi-coding-agent";

/** What Pi reads when it starts. The rest is what it has saved itself, or keys. */
const PARTS =
  /^(settings\.json|mcp\.json|(SYSTEM|APPEND_SYSTEM)\.md|(AGENTS(\.override)?|CLAUDE)\.md|extensions|skills|prompts)$/i;

/** Another text when something in it has changed. */
export function configState(folder: string): string {
  const found: string[] = [];
  const look = (path: string, item: Dirent) => {
    if (item.name === "node_modules" || item.name === ".git") return;
    if (item.isDirectory()) {
      for (const inner of list(path)) look(join(path, inner.name), inner);
      return;
    }
    const about = statSync(path, { throwIfNoEntry: false });
    if (about) found.push(`${path} ${about.mtimeMs} ${about.size}`);
  };
  for (const item of list(folder)) if (PARTS.test(item.name)) look(join(folder, item.name), item);
  return found.sort().join("\n");
}

/** Pi reads the text itself when it needs it, but has the name and the description from the start. */
export function skillState(folder: string): string {
  const about = statSync(join(folder, "SKILL.md"), { throwIfNoEntry: false });
  return `${folder} ${about?.mtimeMs} ${about?.size}`;
}

function list(folder: string): Dirent[] {
  try {
    return readdirSync(folder, { withFileTypes: true });
  } catch {
    return []; // It was removed at this moment.
  }
}

/** What is wrong in the configuration. */
export function problemsIn(loader: DefaultResourceLoader, settings: SettingsManager): string[] {
  return [
    ...settings.drainErrors().map(({ scope, error }) => `The ${scope} settings cannot be read: ${error.message}`),
    ...loader.getExtensions().errors.map(({ path, error }) => `${path}: ${error}`),
    ...loader.getSkills().diagnostics.map(({ path, message }) => [path, message].filter(Boolean).join(": ")),
  ];
}

/** True if a file is in a folder, also if a link in the path leads somewhere else. */
export function isInside(file: string, folder: string): boolean {
  const way = relative(real(folder), real(file));
  return way !== ".." && !/^\.\.[\\/]/.test(way) && !isAbsolute(way);
}

/** A file that is not there yet is where its folder is. */
function real(path: string): string {
  const full = resolve(path);
  try {
    return realpathSync.native(full);
  } catch {
    const above = dirname(full);
    return above === full ? full : join(real(above), relative(above, full));
  }
}
