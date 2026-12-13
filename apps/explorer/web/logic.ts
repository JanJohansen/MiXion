// The parts of the Explorer that can be tested without a browser.

import {
  ACTIONS,
  type Descriptor,
  type IsA,
  isStream,
  LinkTypes,
  type LinkInfo,
  type Offer,
  type Permissions,
  type PortKind,
  type ResolvedType,
} from "@mixion/core";

/** Ins and calls receive. Outs and events send. */
export const COUNTERPART: Record<PortKind, PortKind> = {
  ins: "outs",
  outs: "ins",
  events: "calls",
  calls: "events",
};

export interface LinkEnd {
  object: string;
  type: ResolvedType;
  port: string;
}

export interface Candidate {
  ref: string;
  port: string;
  /** Why it cannot be chosen, although the type fits. */
  obstacle: string | null;
}

/** The ports of one object that could be linked to `end`. The hub has the last word. */
export function candidates(
  end: LinkEnd,
  object: string,
  type: ResolvedType,
  linksByPort: Map<string, LinkInfo[]>,
  isA: IsA,
): Candidate[] {
  const kind = end.port.split(".")[0] as PortKind;
  const isSource = kind === "outs" || kind === "events";
  const result: Candidate[] = [];
  for (const name of Object.keys(type[COUNTERPART[kind]])) {
    const other: LinkEnd = { object, type, port: `${COUNTERPART[kind]}.${name}` };
    const [from, to] = isSource ? [end, other] : [other, end];
    if (from.object === to.object) continue;
    if (new LinkTypes(isA).link("test", from, to) !== null || usesStream(other)) continue;
    const ref = `${object}#${other.port}`;
    result.push({ ref, port: other.port, obstacle: obstacleFor(from, to, linksByPort) });
  }
  return result;
}

function obstacleFor(from: LinkEnd, to: LinkEnd, linksByPort: Map<string, LinkInfo[]>): string | null {
  const links = linksByPort.get(`${to.object}#${to.port}`) ?? [];
  if (links.some((link) => link.from === `${from.object}#${from.port}`)) return "linked already";
  if (!to.port.startsWith("ins.")) return null;
  if (links.some(({ exclusive }) => exclusive)) return "has an exclusive link";
  // Any number of events can set an in, next to the one value that it follows.
  const isValue = (ref: string) => ref.includes("#outs.");
  const isFollowing = links.some((link) => isValue(link.from)) && !to.type.ins[to.port.slice("ins.".length)]?.multi;
  return isFollowing && from.port.startsWith("outs.") ? "follows another value" : null;
}

function usesStream({ type, port }: LinkEnd): boolean {
  const [kind, name] = port.split(".") as [PortKind, string];
  return (kind === "ins" || kind === "outs") && isStream(type[kind][name]!);
}

/** Such as "share Lamp; read and control everything". */
export function describePermissions(permissions: Permissions): string {
  const groups = new Map<string, string[]>();
  for (const action of ACTIONS) {
    const list = permissions[action];
    if (list.length === 0) continue;
    const types = list.includes("*") ? "everything" : list.join(", ");
    groups.set(types, [...(groups.get(types) ?? []), action]);
  }
  const join = (words: string[]) => words.join(", ").replace(/, ([^,]*)$/, " and $1");
  const parts = [...groups].map(([types, actions]) => `${join(actions)} ${types}`);
  if (permissions.record) parts.push("record history");
  if (permissions.code && !permissions.admin) parts.push("write code for flows");
  if (permissions.admin) parts.push("approve devices");
  return parts.join("; ") || "nothing";
}

/** What the Host tells about a plugin. */
export interface PluginAbout {
  title: string;
  description: string;
  version: string;
  author: string;
  license: string;
  homepage: string;
  repository: string;
  icon: string;
  isOwn: boolean;
  parts: ("server" | "web" | "operators")[];
  asksFor: string[];
}
export interface PluginState {
  program: "running" | "restarting" | "stopped" | "unapproved" | "none";
}

/**
 * What a plugin has brought. The types of its nodes are named after it, such as "time.Delay",
 * and the flow server offers them. Its program has an identity of its own.
 */
export function contentsOf(
  id: string,
  plugins: Record<string, Pick<PluginAbout, "parts">>,
  all: { objects: readonly Descriptor[]; offers: readonly Offer[] },
): { nodes: Offer[]; offers: Offer[]; objects: Descriptor[] } {
  const isFromIt = (ref: string) => ref.startsWith(`plugin-${id}/`);
  const isNodeOf = (plugin: string, { type }: Offer) =>
    plugins[plugin]!.parts.includes("operators") && type.startsWith(`${plugin}.`);
  const isNode = (offer: Offer) => Object.keys(plugins).some((plugin) => isNodeOf(plugin, offer));
  return {
    nodes: all.offers.filter((offer) => isNodeOf(id, offer)),
    offers: all.offers.filter((offer) => isFromIt(offer.id) && !isNode(offer)),
    objects: all.objects.filter((object) => isFromIt(object.id) && !object.internal),
  };
}
