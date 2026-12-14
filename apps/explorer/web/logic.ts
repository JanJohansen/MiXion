// The parts of the Explorer that can be tested without a browser.

import {
  type IsA,
  isStream,
  LinkTypes,
  type LinkInfo,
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

/** A device with more objects than this is closed until somebody opens it. */
const MANY = 20;
export type Choices = Record<string, boolean>;

/** Whether the objects of a device are shown in the list. `choices` is what somebody has opened or closed. */
export function isOpen(
  { device, items }: { device: string; items: unknown[] },
  { choices, isSearching, selected }: { choices: Choices; isSearching: boolean; selected: string },
): boolean {
  if (isSearching) return true; // What was found must be seen.
  if (Object.hasOwn(choices, device)) return choices[device]!;
  return items.length <= MANY || selected.startsWith(`${device}/`);
}

/** What was saved in this browser, if it makes sense. */
export function readChoices(saved: string | null): Choices {
  try {
    const all = Object.entries(JSON.parse(saved ?? "{}") ?? {});
    return Object.fromEntries(all.filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
  } catch {
    return {};
  }
}
