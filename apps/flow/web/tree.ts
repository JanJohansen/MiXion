// The flows as a tree. A flow only has the name of its folder, such as "Light/Hall" (DESIGN 11.2).

export interface TreeFlow {
  id: string;
  name: string;
  folder: string;
}
export type Row =
  | { kind: "folder"; path: string; name: string; depth: number; isOpen: boolean; count: number }
  | { kind: "flow"; id: string; name: string; depth: number };

/** " Light / Hall/" is "Light/Hall". */
export const cleanFolder = (folder: string): string =>
  folder
    .split("/")
    .map((name) => name.trim())
    .filter(Boolean)
    .join("/");

export const isInFolder = (folder: string, path: string): boolean => folder === path || folder.startsWith(`${path}/`);

/** The rows to show. Folders come before flows, and what is in a closed folder is left out. */
export function rowsOf(flows: readonly TreeFlow[], closed: ReadonlySet<string>): Row[] {
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true });
  const all = flows.map((flow) => ({ ...flow, folder: cleanFolder(flow.folder) }));
  const within = (path: string, depth: number): Row[] => {
    const start = path && `${path}/`;
    const inside = all.filter(({ folder }) => folder !== path && folder.startsWith(start));
    const names = [...new Set(inside.map(({ folder }) => folder.slice(start.length).split("/")[0]!))].map((name) => ({ name }));
    return [
      ...names.sort(byName).flatMap(({ name }): Row[] => {
        const folder = start + name;
        const isOpen = !closed.has(folder);
        const count = all.filter((flow) => isInFolder(flow.folder, folder)).length;
        return [{ kind: "folder", path: folder, name, depth, isOpen, count }, ...(isOpen ? within(folder, depth + 1) : [])];
      }),
      ...all
        .filter(({ folder }) => folder === path)
        .sort(byName)
        .map(({ id, name }): Row => ({ kind: "flow", id, name, depth })),
    ];
  };
  return within("", 0);
}

/** All folders, also those that only have other folders in them. */
export function foldersOf(flows: readonly Pick<TreeFlow, "folder">[]): string[] {
  const found = new Set<string>();
  for (const { folder } of flows) {
    const names = cleanFolder(folder).split("/").filter(Boolean);
    names.forEach((_, at) => found.add(names.slice(0, at + 1).join("/")));
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}

/** What changes when a folder gets another name, or is moved into another one: the new folder of each flow in it. */
export function moveFolder(flows: readonly TreeFlow[], from: string, to: string): { id: string; folder: string }[] {
  const target = cleanFolder(to);
  if (target === from || isInFolder(target, from)) return []; // Not into itself.
  return flows
    .map(({ id, folder }) => ({ id, folder: cleanFolder(folder) }))
    .filter(({ folder }) => isInFolder(folder, from))
    .map(({ id, folder }) => ({ id, folder: cleanFolder(target + folder.slice(from.length)) }));
}
