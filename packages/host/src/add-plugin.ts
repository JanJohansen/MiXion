// Installs a plugin from another repository (DESIGN 14.3):
// bun mixion plugin add https://example.com/my-plugin.git

import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { FOLDERS, type Plugin, readPlugin } from "./plugins";

export interface AddOptions {
  root: string;
  /** Anything that Git can clone. A tag, branch or commit can follow after #. */
  address: string;
  /** The name of its folder. By default, it comes from the address. */
  name?: string | undefined;
  /** Nothing in the plugin has run when this is called. */
  approve(plugin: Plugin): boolean;
  log(text: string): void;
}

/** Returns null if the plugin was not approved, and then nothing is left of it. */
export async function addPlugin(options: AddOptions): Promise<Plugin | null> {
  const { root, approve, log } = options;
  const [address = "", version] = options.address.split("#", 2);
  const id = options.name ? validName(options.name) : nameFrom(address);
  for (const parent of FOLDERS) {
    if (existsSync(join(root, parent, id))) {
      throw new Error(`There is already a folder ${parent}/${id}. Use --name to choose another name`);
    }
  }

  // Names that start with a dot are not seen as plugins, in case this is interrupted.
  const waiting = join(root, "plugins", `.${id}`);
  const folder = join(root, "plugins", id);
  mkdirSync(join(root, "plugins"), { recursive: true });
  rmSync(waiting, { recursive: true, force: true });
  let isDone = false;
  try {
    log(`Downloading ${address}`);
    await run(["git", "clone", "--quiet", "--", address, waiting], root);
    const wanted = version ?? (await newestTag(waiting)) ?? "HEAD";
    // The plugin stays at this commit, whatever happens in its repository.
    await run(["git", "checkout", "--quiet", "--detach", await commitOf(waiting, wanted)], waiting);
    const commit = (await run(["git", "log", "-1", "--format=%h, %cs"], waiting)).trim();
    log(`Version ${wanted === "HEAD" ? "" : `${wanted}, `}commit ${commit}`);

    const found = readPlugin(id, waiting);
    if (!found) throw new Error(`${address} is not a plugin: its package.json has no "mixion"`);
    if (!approve({ ...found, isOwn: false })) return null;
    renameSync(waiting, folder);
    log("Installing its dependencies");
    const isLocked = ["bun.lock", "bun.lockb"].some((file) => existsSync(join(folder, file)));
    await run([process.execPath, "install", ...(isLocked ? ["--frozen-lockfile"] : [])], folder);
    isDone = true;
    return { ...readPlugin(id, folder)!, isOwn: false };
  } finally {
    rmSync(waiting, { recursive: true, force: true });
    if (!isDone) rmSync(folder, { recursive: true, force: true });
  }
}

/** "https://example.com/mixion-plugin-radio.git" becomes "radio". */
function nameFrom(address: string): string {
  const last = address.replace(/[\\/]+$/, "").split(/[\\/:]/).at(-1) ?? "";
  return validName(last.replace(/\.git$/, "").replace(/^mixion-(plugin-)?/, "").toLowerCase());
}

function validName(name: string): string {
  if (/^[a-z0-9][a-z0-9-]*$/.test(name)) return name;
  throw new Error(`"${name}" cannot be the name of a plugin. Choose one with --name`);
}

async function newestTag(folder: string): Promise<string | undefined> {
  const tags = (await run(["git", "tag", "--sort=-version:refname"], folder)).split("\n");
  return tags.find((tag) => /^v?\d+(\.\d+)*$/.test(tag));
}

async function commitOf(folder: string, version: string): Promise<string> {
  // A branch is only known as origin/<branch> after a clone.
  for (const name of [version, `origin/${version}`]) {
    const found = await run(["git", "rev-parse", "--verify", "--quiet", "--end-of-options", `${name}^{commit}`], folder)
      .catch(() => "");
    if (found) return found.trim();
  }
  throw new Error(`There is no version "${version}"`);
}

export async function run(command: string[], cwd: string): Promise<string> {
  const { GIT_DIR: _, GIT_WORK_TREE: __, ...env } = process.env;
  const child = Bun.spawn(command, { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [output, errors] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  if ((await child.exited) === 0) return output;
  throw new Error(`${command.slice(0, 2).join(" ")} failed:\n${errors || output}`);
}
