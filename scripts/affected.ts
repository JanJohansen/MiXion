// Finds out what a change can affect, for `bun run check --changed`. `bun test --changed` cannot be
// used for this: it does not follow imports from one package of the workspace to another.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export interface Workspace {
  /** Relative to the root, with "/". */
  folder: string;
  name: string;
  hasTests: boolean;
  /** Vue components, which only vue-tsc can check. */
  hasPages: boolean;
  /** What its users also get, since it is a part of what they use. */
  uses: string[];
  /** What only its own tests and tools use. */
  usesInTests: string[];
}

export interface Affected {
  /** Folders with tests to run, and those that are left out. */
  tests: string[];
  leftOut: string[];
  /** Folders with Vue components to check. */
  pages: string[];
  /** Something other than texts has changed. */
  isCode: boolean;
}

/** Files that tests read in folders which their package.json does not tell about. */
const ALSO_READ: Record<string, string[]> = {
  "apps/flow": ["examples/flows/"],
  "packages/host": ["templates/"],
  // scripts/flow-models and scripts/dashboard-models, which have no package.json.
  scripts: ["apps/dashboard/server/", "apps/dashboard/shared/", "apps/flow/server/", "apps/flow/shared/", "node-types/logic/", "node-types/math/", "node-types/time/", "packages/agent/src/"],
};
/** This folder is not a workspace, but has tests. */
const SCRIPTS = "scripts";
/** Nothing in `check` looks at these. */
const NOT_CHECKED = /\.md$|^docs\/|^\.|^scripts\/(agentScripts|trials)\//;

export function workspacesIn(root: string): Workspace[] {
  const read = (file: string) => JSON.parse(readFileSync(join(root, file), "utf8"));
  const has = (folder: string, pattern: string) => filesIn(join(root, folder), pattern).length > 0;
  const manifests = (read("package.json").workspaces as string[]).flatMap((pattern) => filesIn(root, `${pattern}/package.json`));
  const workspaces = manifests.map((file) => {
    const { name, dependencies, peerDependencies, optionalDependencies, devDependencies } = read(file);
    const folder = dirname(file);
    return {
      folder,
      name,
      hasTests: has(folder, "**/*.test.ts"),
      hasPages: has(folder, "**/*.vue"),
      uses: Object.keys({ ...dependencies, ...peerDependencies, ...optionalDependencies }),
      usesInTests: Object.keys(devDependencies ?? {}),
    };
  });
  return workspaces.sort((a, b) => a.folder.localeCompare(b.folder));
}

function filesIn(folder: string, pattern: string): string[] {
  return [...new Bun.Glob(pattern).scanSync({ cwd: folder })]
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => !/(^|\/)(node_modules|dist)\//.test(file));
}

/** What must be checked when these files have changed. They are relative to the root, with "/". */
export function affectedBy(files: string[], workspaces: Workspace[]): Affected {
  const code = files.filter((file) => !NOT_CHECKED.test(file));
  const affected = new Set<string>();
  const add = (changed: Workspace) => {
    if (affected.has(changed.folder)) return;
    affected.add(changed.folder);
    for (const other of workspaces) if (other.uses.includes(changed.name)) add(other);
  };
  // Only their own tests are affected, and not those who use them.
  const addTests = new Set<string>();

  for (const file of code) {
    for (const [folder, read] of Object.entries(ALSO_READ)) {
      if (read.some((path) => file.startsWith(path))) addTests.add(folder);
    }
    // scripts/vue-templates.test.ts compiles all components.
    if (file.endsWith(".vue")) addTests.add(SCRIPTS);
    const owner = workspaces.find(({ folder }) => file.startsWith(`${folder}/`));
    if (file.endsWith("package.json") || (!owner && !file.startsWith(`${SCRIPTS}/`))) {
      // Which packages there are, or something that all of them use, such as tsconfig.json.
      for (const workspace of workspaces) add(workspace);
      addTests.add(SCRIPTS);
    } else if (!owner) addTests.add(SCRIPTS);
    else if (file.endsWith(".test.ts")) addTests.add(owner.folder);
    else add(owner);
  }
  const changedNames = workspaces.filter(({ folder }) => affected.has(folder)).map(({ name }) => name);
  for (const { folder, usesInTests } of workspaces) {
    if (usesInTests.some((name) => changedNames.includes(name))) addTests.add(folder);
  }

  const withTests = [...workspaces.filter(({ hasTests }) => hasTests).map(({ folder }) => folder), SCRIPTS];
  const isAffected = (folder: string) => affected.has(folder) || addTests.has(folder);
  return {
    tests: withTests.filter(isAffected),
    leftOut: withTests.filter((folder) => !isAffected(folder)),
    pages: workspaces.filter(({ folder, hasPages }) => hasPages && isAffected(folder)).map(({ folder }) => folder),
    isCode: code.length > 0,
  };
}

/** What differs from a commit, also files that are new and not added yet. */
export function changedFiles(root: string, since: string): string[] {
  const git = (...args: string[]) => {
    const { exitCode, stdout, stderr } = Bun.spawnSync(["git", ...args], { cwd: root });
    if (exitCode !== 0) throw new Error(stderr.toString().trim());
    return stdout.toString().split("\0").filter(Boolean);
  };
  if (!existsSync(join(root, ".git"))) throw new Error("This is not a Git repository");
  const changed = git("diff", "--name-only", "--no-renames", "-z", since, "--");
  const added = git("ls-files", "--others", "--exclude-standard", "-z");
  return [...new Set([...changed, ...added])].sort();
}
