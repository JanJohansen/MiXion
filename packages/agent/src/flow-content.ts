// What a flow consists of, and how two versions of it differ, for a person who decides about it.

import { isEqual, type Json, own } from "@mixion/core";
import type { DefinitionOf, ValueOf } from "@mixion/sdk";

type Draft = ValueOf<DefinitionOf<"Flow@1">["ins"]["draft"]>;
export interface Node {
  object?: string;
  create?: string;
  name?: string;
  ins?: Record<string, Json>;
}
export interface Link {
  from: string;
  to: string;
  exclusive?: boolean;
}
export interface Content {
  nodes: Record<string, Node>;
  links: Record<string, Link>;
}

/** Without where nodes are and what they show, and what is as it would be anyway. */
export function contentOf(draft: Draft | null): Content {
  const nodes = Object.entries(draft?.nodes ?? {}).map(([id, { object, create, name, ins }]) => [
    id,
    {
      ...(object && { object }),
      ...(create && { create }),
      ...(name && { name }),
      ...(Object.keys(ins ?? {}).length > 0 && { ins }),
    },
  ]);
  const links = Object.entries(draft?.links ?? {}).map(([id, { from, to, exclusive }]) => [id, { from, to, ...(exclusive && { exclusive }) }]);
  return { nodes: Object.fromEntries(nodes), links: Object.fromEntries(links) };
}

/** "motion.active" is the node and its port. */
export function splitEnd(end: string): { node: string; port: string } {
  const at = end.indexOf(".");
  return { node: end.slice(0, at), port: end.slice(at + 1) };
}

/** What is new, changed and removed, as a text. `nameOf` tells what people call a node. */
export function differences(before: Content, after: Content, nameOf: (node: Node) => string): string {
  const everyone = Object.entries({ ...before.nodes, ...after.nodes });
  const titleOf = ({ nodes }: Content, id: string) => {
    const node = own(nodes, id);
    if (!node) return id;
    const name = nameOf(node);
    const isShared = everyone.some(([other, node]) => other !== id && nameOf(node) === name);
    return isShared ? `${name} (${id})` : name;
  };
  const endOf = (content: Content, end: string) => `${titleOf(content, splitEnd(end).node)}: ${splitEnd(end).port}`;
  const linkOf = (content: Content, { from, to, exclusive }: Link) =>
    `${endOf(content, from)} → ${endOf(content, to)}${exclusive ? " (exclusive)" : ""}`;
  const shown = (value: Json | undefined) => (value === undefined ? "nothing" : JSON.stringify(value));
  const added: string[] = [];
  const changed: string[] = [];
  const removed: string[] = [];

  for (const [id, node] of Object.entries(after.nodes)) {
    const old = own(before.nodes, id);
    const settings = Object.entries(node.ins ?? {});
    if (!old) {
      const list = settings.map(([port, value]) => `${port} = ${shown(value)}`).join(", ");
      added.push(titleOf(after, id) + (list && ` with ${list}`));
      continue;
    }
    if (old.object !== node.object || old.create !== node.create) {
      changed.push(`${titleOf(before, id)} becomes ${titleOf(after, id)} (${node.object || node.create})`);
    } else if (old.name !== node.name) changed.push(`${titleOf(before, id)} is now called ${titleOf(after, id)}`);
    for (const port of new Set([...Object.keys(old.ins ?? {}), ...settings.map(([port]) => port)])) {
      const [was, is] = [own(old.ins ?? {}, port), own(node.ins ?? {}, port)];
      if (!isEqual(was, is)) changed.push(`${titleOf(after, id)}: ${port} from ${shown(was)} to ${shown(is)}`);
    }
  }
  for (const id of Object.keys(before.nodes)) if (!own(after.nodes, id)) removed.push(titleOf(before, id));
  const isIn = ({ links }: Content, link: Link) =>
    Object.values(links).some(({ from, to, exclusive = false }) => from === link.from && to === link.to && exclusive === (link.exclusive ?? false));
  for (const link of Object.values(after.links)) if (!isIn(before, link)) added.push(linkOf(after, link));
  for (const link of Object.values(before.links)) if (!isIn(after, link)) removed.push(linkOf(before, link));

  const controlled = Object.values(after.links).flatMap(({ to }) => {
    const node = own(after.nodes, splitEnd(to).node);
    return node?.object ? [nameOf(node)] : [];
  });
  const part = (title: string, lines: string[]) => (lines.length > 0 ? [`${title}:\n${lines.map((line) => `  ${line}`).join("\n")}`] : []);
  return [
    controlled.length > 0 ? `It can change: ${[...new Set(controlled)].join(", ")}` : "It changes no devices",
    ...part("New", added),
    ...part("Changed", changed),
    ...part("Removed", removed),
  ].join("\n\n");
}
