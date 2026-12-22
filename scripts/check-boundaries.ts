// Stops packages/ from depending on apps/, node-types/, connectors/ or anything
// else outside packages/. See "Folders" in docs/DEVELOPMENT.md.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
];

// Finds static, dynamic and type-only imports, re-exports and require().
const IMPORT = /\b(?:from|import|require)\s*\(?\s*["'`]([^"'`\n]+)["'`]/g;
const SOURCE = /\.(?:[cm]?[jt]sx?|vue)$/;

function filesIn(root: string, pattern: string): string[] {
  return [...new Bun.Glob(pattern).scanSync({ cwd: root, dot: true })]
    .filter((file) => !file.split(/[\\/]/).includes("node_modules"))
    .map((file) => join(root, file));
}

/** Names of all workspaces that packages/ must not use. */
function forbiddenNames(root: string): Set<string> {
  const names = new Set<string>();
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (["packages", "node_modules", ".git"].includes(entry.name)) continue;
    for (const file of filesIn(join(root, entry.name), "**/package.json")) {
      const { name } = JSON.parse(readFileSync(file, "utf8"));
      if (name) names.add(name);
    }
  }
  return names;
}

export function findViolations(root: string): string[] {
  const packages = join(root, "packages");
  if (!existsSync(packages)) return [];

  const forbidden = forbiddenNames(root);
  const violations: string[] = [];
  const report = (file: string, target: string) =>
    violations.push(`${relative(root, file).replaceAll(sep, "/")} depends on ${target}`);

  const isOutside = (file: string, path: string) =>
    !resolve(dirname(file), path).startsWith(packages + sep);

  for (const file of filesIn(packages, "**/package.json")) {
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    for (const field of DEPENDENCY_FIELDS) {
      for (const [name, version] of Object.entries<string>(manifest[field] ?? {})) {
        const path = /^(?:file|link|portal):(.*)$/.exec(version)?.[1];
        // An alias such as "workspace:@mixion/flow@*" names the real package in the version.
        const aliased = [...forbidden].some((other) => version.includes(`:${other}`));
        if (forbidden.has(name) || aliased || (path && isOutside(file, path))) report(file, name);
      }
    }
  }

  for (const file of filesIn(packages, "**/*").filter((path) => SOURCE.test(path))) {
    for (const [, target] of readFileSync(file, "utf8").matchAll(IMPORT)) {
      if (!target) continue;
      const isPath = target.startsWith(".");
      const isForbidden = isPath
        ? isOutside(file, target)
        : [...forbidden].some((name) => target === name || target.startsWith(`${name}/`));
      if (isForbidden) report(file, target);
    }
  }
  return violations;
}

if (import.meta.main) {
  const violations = findViolations(resolve(import.meta.dir, ".."));
  if (violations.length > 0) {
    console.error("packages/ may only depend on packages/:\n  " + violations.join("\n  "));
    process.exit(1);
  }
  console.log("Boundaries OK");
}
