// Makes a plugin from the template: bun mixion plugin new my-plugin

import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { FOLDERS } from "./plugins";

const SKIP = new Set(["node_modules", "dist"]);

/** Returns the folder of the new plugin. */
export function createPlugin(root: string, id: string): string {
  if (!/^[a-z][a-z0-9-]*$/.test(id)) {
    throw new Error("The name must be lower-case letters, digits and -, starting with a letter");
  }
  const folder = join(root, "plugins", id);
  for (const parent of FOLDERS) {
    if (existsSync(join(root, parent, id))) throw new Error(`There is already a folder ${parent}/${id}`);
  }
  cpSync(join(root, "templates", "plugin"), folder, {
    recursive: true,
    filter: (path) => !SKIP.has(basename(path)),
  });

  // "Example" in the template is the title, and "example" the name.
  const words = id.replaceAll("-", " ");
  const title = words[0]!.toUpperCase() + words.slice(1);
  for (const file of filesIn(folder)) {
    const text = readFileSync(file, "utf8");
    writeFileSync(file, text.replace(/\bExample\b/g, title).replace(/\bexample\b/g, id));
  }
  return folder;
}

function filesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? filesIn(path) : [path];
  });
}
