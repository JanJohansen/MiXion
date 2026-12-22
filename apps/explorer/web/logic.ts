// The parts of the Explorer that can be tested without a browser.

import {
  type IsA,
  LinkTypes,
  type LinkInfo,
  type PortKind,
  type ResolvedType,
} from "@mixion/core";

/** What the ports of a section can be linked to. Inputs and calls receive. Outputs, events and call outputs send. */
const COUNTERPARTS: Record<PortKind, PortKind[]> = {
  ins: ["outs"],
  outs: ["ins"],
  events: ["calls"],
  calls: ["events", "callers"],
  callers: ["calls"],
};
export const isSourceKind = (kind: string): boolean => ["outs", "events", "callers"].includes(kind);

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
  const result: Candidate[] = [];
  const ports = COUNTERPARTS[kind].flatMap((other) => Object.keys(type[other]).map((name) => `${other}.${name}`));
  for (const port of ports) {
    const other: LinkEnd = { object, type, port };
    const [from, to] = isSourceKind(kind) ? [end, other] : [other, end];
    if (from.object === to.object) continue;
    if (new LinkTypes(isA).link("test", from, to) !== null) continue;
    const ref = `${object}#${other.port}`;
    result.push({ ref, port: other.port, obstacle: obstacleFor(from, to, linksByPort) });
  }
  return result;
}

function obstacleFor(from: LinkEnd, to: LinkEnd, linksByPort: Map<string, LinkInfo[]>): string | null {
  const links = linksByPort.get(`${to.object}#${to.port}`) ?? [];
  if (links.some((link) => link.from === `${from.object}#${from.port}`)) return "linked already";
  if (from.port.startsWith("callers.") && linksByPort.get(`${from.object}#${from.port}`)?.length) return "the call output has a link";
  if (!to.port.startsWith("ins.")) return null;
  if (links.some(({ exclusive }) => exclusive)) return "has an exclusive link";
  // Any number of events can set an input, next to the one value that it follows.
  const isValue = (ref: string) => ref.includes("#outs.");
  const isFollowing = links.some((link) => isValue(link.from)) && !to.type.ins[to.port.slice("ins.".length)]?.multi;
  return isFollowing && from.port.startsWith("outs.") ? "follows another value" : null;
}
