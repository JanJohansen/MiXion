// Uses changes while MiXion runs: `bun mixion start --dev` (DESIGN 14.2). It does as little as
// possible, so that a change to one page does not stop the flows.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { FOLDERS, type Plugin } from "./plugins";

/** Each commit, or each file that is saved. */
export type FollowMode = "commits" | "saves";

export interface Effect {
  /** Almost everything uses what has changed. */
  needsRestart: boolean;
  /** Web apps may have to be built again, or a plugin has been added, changed or removed. */
  needsRefresh: boolean;
  /** The plugins whose programs must restart. */
  programs: string[];
}

/** The hub, the Host, and what every program uses. */
const EVERYWHERE = ["packages/core/", "packages/sdk/", "packages/hub/", "packages/host/", "package.json", "bun.lock"];
const PAUSE_MS = 1000;

const isInside = (file: string, folder: string) => file.startsWith(`${folder}/`);
const withSlashes = (path: string) => path.replaceAll("\\", "/");

/** Tests, texts and what has been built are not used by anything that runs. */
export function isUsed(file: string): boolean {
  const parts = file.split("/");
  if (parts.some((part) => part.startsWith(".") || ["node_modules", "dist", "test"].includes(part))) return false;
  return !/\.(md|test\.ts)$/.test(file);
}

/** What to do when these files have changed. They are relative to the root, with "/". */
export function effectOf(files: string[], root: string, plugins: Plugin[]): Effect {
  const effect: Effect = { needsRestart: false, needsRefresh: false, programs: [] };
  const programs = new Set<string>();
  const add = ({ id, server }: Plugin) => void (server && programs.add(id));

  for (const file of files.filter(isUsed)) {
    if (EVERYWHERE.some((path) => (path.endsWith("/") ? file.startsWith(path) : file === path))) {
      effect.needsRestart = true;
      continue;
    }
    if (isInside(file, "packages/ui")) {
      effect.needsRefresh = true;
      continue;
    }
    const [, shared] = /^packages\/([^/]+)\//.exec(file) ?? [];
    if (shared) {
      for (const plugin of plugins.filter(({ folder }) => uses(folder, `@mixion/${shared}`))) {
        add(plugin);
        if (plugin.web) effect.needsRefresh = true;
      }
      continue;
    }
    const plugin = plugins.find(({ folder }) => isInside(file, withSlashes(relative(root, folder))));
    if (!plugin) {
      // Perhaps it is new.
      if (FOLDERS.some((folder) => isInside(file, folder))) effect.needsRefresh = true;
      continue;
    }
    const part = partOf(file, root, plugin);
    if (part === "controls") continue; // Pages look for them by themselves.
    if (plugin.nodeTypes) for (const other of plugins) if (other.usesNodeTypes) add(other);
    if (part !== "server") effect.needsRefresh = true;
    if (part !== "web") add(plugin);
  }
  effect.programs = [...programs];
  return effect;
}

/** A plugin can have its program and its web app in folders of their own, and share the rest. */
function partOf(file: string, root: string, { folder, server, web, controls }: Plugin): "server" | "web" | "controls" | "both" {
  const has = (path: string | undefined) =>
    path !== undefined && dirname(path) !== folder && isInside(file, withSlashes(relative(root, dirname(path))));
  return has(controls) ? "controls" : has(web) ? "web" : has(server) ? "server" : "both";
}

function uses(folder: string, name: string): boolean {
  const { dependencies = {} } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  return Object.hasOwn(dependencies, name);
}

export interface FollowOptions {
  root: string;
  mode: FollowMode;
  /** Called with the files that have changed, one time after the other. */
  onChange: (files: string[]) => Promise<void>;
  log: (text: string) => void;
  pauseMs?: number;
}

/** Looks for changes until it is stopped. What is there now is not a change. */
export function follow({ root, mode, onChange, log, pauseMs = PAUSE_MS }: FollowOptions): { stop(): void } {
  const look = mode === "commits" ? commitsIn(root) : savesIn(root);
  let isStopped = false;
  void (async () => {
    let problem = "";
    while (!isStopped) {
      try {
        const files = look();
        if (files.length > 0) await onChange(files);
        problem = "";
      } catch (error) {
        // Once, and not every second.
        if (problem !== (error as Error).message) log(`Changes could not be used: ${(error as Error).message}`);
        problem = (error as Error).message;
      }
      await Bun.sleep(pauseMs);
    }
  })();
  return { stop: () => void (isStopped = true) };
}

// --- Commits ---

/** Plugins from others are repositories of their own (DESIGN 14.3). */
function commitsIn(root: string): () => string[] {
  if (!existsSync(join(root, ".git"))) throw new Error("MiXion is not a Git repository here, so it can only follow saved files");
  const known = new Map<string, { mark: number; commit: string }>();
  const look = () => {
    const changed: string[] = [];
    for (const folder of ["", ...pluginRepositories(root)]) {
      const path = join(root, folder);
      const before = known.get(folder);
      // Git writes here when it moves to another commit, so it need not be asked every second.
      const mark = timeOf(join(path, ".git", "logs", "HEAD"));
      if (before && mark !== 0 && mark === before.mark) continue;
      const commit = git(path, "rev-parse", "HEAD").trim();
      known.set(folder, { mark, commit });
      if (!before || before.commit === commit) continue;
      const files = git(path, "diff", "--name-only", "--no-renames", "-z", before.commit, commit).split("\0").filter(Boolean);
      changed.push(...files.map((file) => (folder ? `${folder}/${file}` : file)));
    }
    return changed;
  };
  look();
  return look;
}

function pluginRepositories(root: string): string[] {
  const folder = join(root, "plugins");
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    // A new one has no commits yet.
    .filter((name) => existsSync(join(folder, name, ".git", "logs", "HEAD")))
    .map((name) => `plugins/${name}`);
}

function git(folder: string, ...args: string[]): string {
  const { exitCode, stdout, stderr } = Bun.spawnSync(["git", ...args], { cwd: folder });
  if (exitCode !== 0) throw new Error(`git ${args[0]} in ${folder}: ${stderr.toString().trim()}`);
  return stdout.toString();
}

// --- Saved files ---

function savesIn(root: string): () => string[] {
  let used = timesIn(root);
  let previous = used;
  return () => {
    const now = timesIn(root);
    const isQuiet = changesBetween(previous, now).length === 0;
    previous = now;
    // Somebody may be saving many files, or Git may be changing them.
    if (!isQuiet) return [];
    const changed = changesBetween(used, now);
    used = now;
    return changed;
  };
}

function changesBetween(before: Map<string, number>, now: Map<string, number>): string[] {
  const changed = [...now].filter(([file, time]) => before.get(file) !== time).map(([file]) => file);
  return [...changed, ...[...before.keys()].filter((file) => !now.has(file))];
}

/** Reading the times is quick, and works in the same way on every system. */
function timesIn(root: string): Map<string, number> {
  const times = new Map<string, number>();
  const read = (folder: string) => {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
      const path = `${folder}/${entry.name}`;
      if (!isUsed(path)) continue;
      if (entry.isDirectory()) read(path);
      else if (entry.isFile()) times.set(path, timeOf(join(root, path)));
    }
  };
  for (const folder of ["packages", ...FOLDERS]) if (existsSync(join(root, folder))) read(folder);
  for (const file of ["package.json", "bun.lock"]) times.set(file, timeOf(join(root, file)));
  return times;
}

const timeOf = (path: string) => statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0;
