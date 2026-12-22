// What a flow consists of, and how it is checked. The flow server decides, and the editor uses
// the same rules to show problems while somebody is drawing (DESIGN 11.3).

import { checkValue, type IsA, LinkTypes, type ResolvedType } from "@mixion/core";
import type { DefinitionOf, ValueOf } from "@mixion/sdk";
import { CALLS_ALREADY, explainRefusal, FOLLOWS_ALREADY } from "./refusals";

type FlowType = DefinitionOf<"Flow@1">;
export type FlowContent = ValueOf<FlowType["ins"]["draft"]>;
export type FlowNode = NonNullable<FlowContent["nodes"]>[string];
export type FlowLink = NonNullable<FlowContent["links"]>[string];

export const EMPTY_FLOW: FlowContent = { nodes: {}, links: {}, layout: {} };

/** A node's id is a part of the text "motion.active" and of the id "flow/evening.motion". */
const NODE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** A loop is allowed if it passes through a node type with this tag, such as Delay. */
const DELAY_TAG = "delay";

/** The types of shared values, such as "shared.SomebodyIsHome@1", and their tag (DESIGN 11.9). */
export const SHARED_PREFIX = "shared.";
export const SHARED_TAG = "shared";
export const isShared = (type: string): boolean => type.startsWith(SHARED_PREFIX);

/** What the check needs to know about everything outside the flow. */
export interface Surroundings {
  type(id: string): ResolvedType | undefined;
  /** The type of an object, or undefined if nobody has heard of it. */
  typeOfObject(id: string): string | undefined;
  isOffered(type: string): boolean;
  isA: IsA;
  /** What a plugin shows on nodes of a type, below the ports. Only the editor needs it. */
  areaOf?(type: string): { height: number; width?: number } | undefined;
}

/** "Hall light" becomes "hall-light", which can be the key of a flow. */
export function newKey(name: string, isTaken: (key: string) => boolean): string {
  const plain = name.normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const key = (plain.toLowerCase().match(/[a-z0-9]+/g)?.join("-") ?? "flow").slice(0, 40);
  if (!isTaken(key)) return key;
  for (let number = 2; ; number++) if (!isTaken(`${key}-${number}`)) return `${key}-${number}`;
}

/** Splits "motion.active" into the node and the port. */
export function splitEnd(end: string): { node: string; name: string } {
  const at = end.indexOf(".");
  return { node: end.slice(0, at), name: end.slice(at + 1) };
}

export function typeOfNode(node: FlowNode, around: Surroundings): ResolvedType | undefined {
  return around.type(node.object ? (around.typeOfObject(node.object) ?? "") : (node.create ?? ""));
}

/** "active" becomes "outs.active" or "events.active". An output, an event and a call output never share a name. */
export function findPort(type: ResolvedType, name: string, side: "from" | "to"): string | undefined {
  const kinds = side === "from" ? (["outs", "events", "callers"] as const) : (["ins", "calls"] as const);
  const kind = kinds.find((kind) => Object.hasOwn(type[kind], name));
  return kind && `${kind}.${name}`;
}

/** One end of a link. A text tells what is wrong, and null that the device is not known yet. */
function endOf(flow: FlowContent, end: string, side: "from" | "to", around: Surroundings) {
  const { node: id, name } = splitEnd(end);
  const node = flow.nodes?.[id];
  if (!node) return `There is no node "${id}"`;
  const type = typeOfNode(node, around);
  if (!type) return null;
  const port = findPort(type, name, side);
  if (!port) return `${type.id} has no ${side === "from" ? "output, event or call output" : "input or call"} "${name}"`;
  return { object: id, type, port };
}

/** What the type variables in a flow stand for, as decided by its links. */
export function linkTypesOf(flow: FlowContent, around: Surroundings): LinkTypes {
  const types = new LinkTypes(around.isA);
  for (const [id, link] of Object.entries(flow.links ?? {})) {
    const from = endOf(flow, link.from, "from", around);
    const to = endOf(flow, link.to, "to", around);
    if (from && to && typeof from !== "string" && typeof to !== "string") types.link(id, from, to);
  }
  return types;
}

/**
 * The inputs that follow a value, such as "delay.input". Their settings are not used. An event only
 * sets an input now and then, so the setting is still what it begins with.
 */
export function followingIns(flow: FlowContent, around: Surroundings): Set<string> {
  const links = Object.values(flow.links ?? {});
  return new Set(links.filter(({ from }) => !isEvent(flow, from, around)).map(({ to }) => to));
}

function isEvent(flow: FlowContent, from: string, around: Surroundings): boolean {
  const end = endOf(flow, from, "from", around);
  return end !== null && typeof end !== "string" && end.port.startsWith("events.");
}

export const refusalText = ({ from, to }: FlowLink, reason: string): string => `${from} cannot be linked to ${to}. ${reason}`;

/** Everything that prevents a flow from being deployed, by place: { "links.l1": "…" }. */
export function checkFlow(flow: FlowContent, around: Surroundings): Record<string, string> {
  const problems: Record<string, string> = {};
  const { nodes = {}, links = {} } = flow;
  for (const [id, node] of Object.entries(nodes)) {
    const found = problemWithNode(id, node, around);
    if (found) problems[`nodes.${id}`] = found;
  }

  const types = new LinkTypes(around.isA);
  /** The links to each input or call so far, by its place. */
  const linked = new Map<string, FlowLink[]>();
  /** The call outputs that have a link, by their places. */
  const calling = new Set<string>();
  const following = followingIns(flow, around);
  for (const [id, link] of Object.entries(links)) {
    const found = problemWithLink(id, link);
    if (found) problems[`links.${id}`] = found;
  }

  for (const [id, node] of Object.entries(nodes)) {
    const type = typeOfNode(node, around);
    if (!type || !node.create) continue;
    for (const [name, value] of Object.entries(node.ins ?? {})) {
      if (following.has(`${id}.${name}`)) continue; // The link decides instead.
      const port = types.typeOf({ object: id, type, port: `ins.${name}` });
      const problem = port ? checkValue(port, value) : { path: "", message: `is not an input of ${type.id}` };
      if (!problem) continue;
      const place = [name, problem.path].filter(Boolean).join(".");
      problems[`nodes.${id}`] ??= `${place} ${problem.message}`;
    }
  }
  for (const id of nodesInLoops(flow, around)) {
    problems[`nodes.${id}`] ??= "It is part of a loop. Put a Delay in the loop";
  }
  return problems;

  function problemWithLink(id: string, link: FlowLink): string | null {
    const from = endOf(flow, link.from, "from", around);
    const to = endOf(flow, link.to, "to", around);
    for (const end of [from, to]) if (typeof end === "string") return end;

    // Two nodes can represent the same device.
    const placeOf = (end: string) => {
      const { node, name } = splitEnd(end);
      return `${nodes[node]!.object || node}.${name}`;
    };
    const { name } = splitEnd(link.to);
    const target = placeOf(link.to);
    const others = linked.get(target) ?? [];
    linked.set(target, [...others, link]);
    if (others.some((other) => other.from === link.from)) return `${link.from} is linked to ${link.to} already`;
    if (!from || !to || typeof from === "string" || typeof to === "string") return null;

    const refused = (reason: string) => refusalText(link, reason);
    if (from.port.startsWith("callers.")) {
      const source = placeOf(link.from);
      if (calling.has(source)) return refused(CALLS_ALREADY);
      calling.add(source);
    }
    const isIn = to.port.startsWith("ins.");
    const isFollowing = others.some((other) => !isEvent(flow, other.from, around));
    if (isIn && isFollowing && !from.port.startsWith("events.") && !to.type.ins[name]?.multi) {
      return refused(FOLLOWS_ALREADY);
    }
    if (isIn && others.length > 0 && [link, ...others].some(({ exclusive }) => exclusive)) {
      return `${link.to} has an exclusive link, which must be the only one`;
    }
    const problem = types.link(id, from, to);
    return problem && refused(explainRefusal(from, to, problem));
  }
}

function problemWithNode(id: string, node: FlowNode, around: Surroundings): string | null {
  if (!NODE_ID.test(id)) return "Its id must be letters, digits, _ and -";
  if (!node.object === !node.create) return 'It needs either "object" or "create"';
  if (node.object) {
    const hasIns = Object.keys(node.ins ?? {}).length > 0;
    return hasIns ? "Only created nodes have settings. Use a Constant to set a value" : null;
  }
  if (!around.type(node.create!)) return `The type ${node.create} is not known`;
  return around.isOffered(node.create!) ? null : `Nobody offers to create ${node.create}`;
}

/**
 * Created nodes and shared values count, since they pass on what they get at once. A link from a call
 * output counts in the direction of the call, and its result makes no loop. A device with
 * both a sensor and a switch is often linked to itself, as in a thermostat, and that does not run in
 * circles.
 */
function nodesInLoops({ nodes = {}, links = {} }: FlowContent, around: Surroundings): string[] {
  const next = new Map<string, string[]>();
  const counts = (id: string) => {
    const node = nodes[id];
    if (!node) return false;
    const tags = typeOfNode(node, around)?.tags ?? [];
    return node.create ? !tags.includes(DELAY_TAG) : tags.includes(SHARED_TAG);
  };
  /** Two nodes can be the same shared value. */
  const same = (id: string) => Object.keys(nodes).filter((other) => nodes[id]!.object && nodes[other]!.object === nodes[id]!.object);
  for (const { from, to } of Object.values(links)) {
    const [a, b] = [splitEnd(from).node, splitEnd(to).node];
    if (!counts(a) || !counts(b)) continue;
    for (const id of new Set([a, ...same(a)])) next.set(id, [...(next.get(id) ?? []), b]);
  }
  const reachesItself = (start: string) => {
    const seen = new Set<string>();
    const waiting = [...next.get(start)!];
    while (waiting.length > 0) {
      const id = waiting.pop()!;
      if (id === start) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      waiting.push(...(next.get(id) ?? []));
    }
    return false;
  };
  return [...next.keys()].filter(reachesItself);
}
