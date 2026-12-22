// The parts of the editor that can be tested without a browser.

import { checkValue, type Field, isEqual, isPlainObject, type Json, own, type Port, type PortType, type ResolvedType } from "@mixion/core";
import { describeCall, describeType, newId } from "@mixion/ui/text";
import {
  findPort,
  type FlowContent,
  type FlowNode,
  linkTypesOf,
  splitEnd,
  type Surroundings,
  typeOfNode,
} from "../shared/flow";
import { explainRefusal, portKind, type PortKind, valuePort } from "../shared/refusals";
import { freePlace, HEADER_HEIGHT, isSameNode, NODE_WIDTH, type NodePorts, portKey, type PortPlace, type Point, ROW_HEIGHT, type Side } from "../shared/layout";

export * from "../shared/layout";
export { newKey } from "../shared/flow";
export { portKind, type PortKind } from "../shared/refusals";

/**
 * What a port is for, its kind and its type, such as "How long it runs" and "seconds: state input, number".
 * `decided` is the type that the links have given it, and `result` the same for the result of a call.
 */
export function hintOf(type: ResolvedType | undefined, port: string, decided?: PortType, result?: Record<string, Field>): string {
  const at = port.indexOf(".");
  const [kind, name] = [port.slice(0, at), port.slice(at + 1)];
  if (!type || !["ins", "outs", "events", "calls", "callers"].includes(kind)) return "";
  const found = own(type[kind as "ins"] as Record<string, Port>, name);
  if (!found) return "";
  const textOf = () => {
    if (kind === "ins" || kind === "outs") return describeType(decided ?? found);
    if (kind === "calls" || kind === "callers") {
      const call = type[kind][name]!;
      const args = decided?.type === "struct" ? decided.fields : call.args;
      const isEmpty = Object.keys(call.args).length + Object.keys(call.result).length === 0;
      return isEmpty ? "" : describeCall({ args, result: result ?? call.result });
    }
    // An event has a struct with its values.
    const fields = type.events[name]!.data ?? {};
    return Object.keys(fields).length === 0 ? "" : describeType(decided ?? { type: "struct", fields });
  };
  const values = textOf();
  const what = `${portKind(port, found)} ${kind === "ins" || kind === "calls" ? "input" : "output"}`;
  const isCombining = kind === "ins" && found.multi;
  const text = [`${what}${isCombining ? " that combines several outputs" : ""}`, values].filter(Boolean).join(", ");
  return [found.description, `${found.label ?? name}: ${text}`].filter(Boolean).join("\n");
}

/** The outline of the symbol of a port, around the point where links end. */
export function symbolOf(side: Side, { port, type }: PortPlace): string {
  switch (portKind(port, type)) {
    case "stream":
      return "M-2-9H2a3 3 0 0 1 3 3V6a3 3 0 0 1-3 3H-2a3 3 0 0 1-3-3V-6a3 3 0 0 1 3-3z";
    case "event":
      return "M0-9 9 0 0 9-9 0z";
    case "call":
      return side === "from" ? "M-7-7H7V7H-7z" : "M-2-7H7V7H-2L-10 0z";
    default: {
      // The tip is half of the symbol of an event, which such an input accepts.
      const acceptsEvents = side === "to" && type && !(type as Port).multi;
      return acceptsEvents ? "M0-7A7 7 0 0 1 0 7L-10 0z" : "M0-7A7 7 0 0 1 0 7 7 7 0 0 1 0-7z";
    }
  }
}

export const colorOf = (kind: PortKind | undefined): string => (kind ? `var(--port-${kind})` : "var(--dim)");

/** The kind of the port at one end of a link. */
export function kindOfEnd(flow: FlowContent, end: string, side: Side, around: Surroundings): PortKind | undefined {
  const found = portAt(flow, end, side, around);
  return found && portKind(found.port, valuePort(found));
}

/**
 * The ports with links, see `portKey`, and the kind whose colour they have. An input has that of its links,
 * unless they are of different kinds.
 */
export function linkedPorts(flow: FlowContent, around: Surroundings): Map<string, PortKind | undefined> {
  const result = new Map<string, PortKind | undefined>();
  for (const { from, to } of Object.values(flow.links ?? {})) {
    const kind = kindOfEnd(flow, from, "from", around);
    result.set(portKey("from", from), kind);
    const key = portKey("to", to);
    const isSame = !result.has(key) || result.get(key) === kind;
    result.set(key, isSame ? kind : kindOfEnd(flow, to, "to", around));
  }
  return result;
}

export function showSetting({ nodes }: FlowContent, id: string, name: string, isShown: boolean): Change {
  const others = (nodes?.[id]?.shown ?? []).filter((other) => other !== name);
  const shown = isShown ? [...others, name] : others;
  return { nodes: { [id]: { shown: shown.length > 0 ? shown : null } } };
}

/** Shows or hides some of the details of a node. */
export function showDetails({ nodes }: FlowContent, id: string, ports: readonly string[], isShown: boolean): Change {
  const others = (nodes?.[id]?.shown ?? []).filter((other) => !ports.includes(other));
  const shown = isShown ? [...others, ...ports] : others;
  return { nodes: { [id]: { shown: shown.length > 0 ? shown : null } } };
}

/** The time until something happens, such as "1:05". */
export function formatRemaining(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60];
  const two = (value: number) => String(value).padStart(2, "0");
  if (seconds < 60) return `${seconds} s`;
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`;
}

/** Longer than this, as JSON, a value is only received on a node while somebody points at its port. */
const LARGE_VALUE = 1000;
export const isLargeValue = (value: Json | null): boolean => value !== null && JSON.stringify(value).length > LARGE_VALUE;
/** These are often long, so not even the first value is received. */
export const isLargeType = (type: PortType | undefined): boolean => type?.type === "list" || type?.type === "map";

/** How to show a value whose port can have any type. */
export function typeOfValue(type: PortType | undefined, value: Json | undefined): PortType {
  if (type && type.type !== "any" && !type.type.startsWith("$")) return type;
  return { type: ["boolean", "number", "string"].includes(typeof value) ? typeof value : "any" } as PortType;
}

/** Where a line ends, seen from the corner of the node. */
export function anchor(ports: NodePorts, name: string, side: Side, width = NODE_WIDTH): Point {
  const row = Math.max(
    0,
    ports[side].findIndex((port) => port.name === name),
  );
  return { x: side === "from" ? width : 0, y: HEADER_HEIGHT + (row + 0.5) * ROW_HEIGHT };
}

export function curve(from: Point, to: Point): string {
  const bend = Math.max(40, Math.min(160, Math.abs(to.x - from.x) / 2));
  return `M${from.x} ${from.y} C${from.x + bend} ${from.y} ${to.x - bend} ${to.y} ${to.x} ${to.y}`;
}

// --- Changes. Each is a patch for the draft, so that several people can edit at once. ---

/** `null` removes something. */
export interface Change {
  nodes?: Record<string, Json>;
  links?: Record<string, Json>;
  layout?: Record<string, Json>;
}

export function addNode(
  flow: FlowContent,
  node: FlowNode,
  name: string,
  place: Point,
  around: Surroundings,
): { id: string; change: Change } {
  const id = newId(name, (id) => Object.hasOwn(flow.nodes ?? {}, id));
  const { x, y } = freePlace({ ...flow, nodes: { ...flow.nodes, [id]: node } }, id, place, around);
  return { id, change: { nodes: { [id]: node as Json }, layout: { [id]: [x, y] } } };
}

export function removeItems(flow: FlowContent, nodes: readonly string[], links: readonly string[]): Change {
  const isGone = (end: string) => nodes.includes(splitEnd(end).node);
  const lost = Object.entries(flow.links ?? {}).filter(([, { from, to }]) => isGone(from) || isGone(to));
  const none = (ids: readonly string[]) => Object.fromEntries(ids.map((id) => [id, null]));
  return {
    nodes: none(nodes),
    layout: none(nodes.filter((id) => flow.layout?.[id])),
    links: none([...links, ...lost.map(([id]) => id)]),
  };
}

/**
 * Makes a link. An input that follows a value follows the new one instead, and a call output makes the new call
 * instead. Events are added.
 */
export function connect(flow: FlowContent, from: string, to: string, around: Surroundings): Change | null {
  const links = Object.entries(flow.links ?? {});
  if (links.some(([, link]) => link.from === from && link.to === to)) return null;
  const { node, name } = splitEnd(to);
  const type = flow.nodes?.[node] && typeOfNode(flow.nodes[node], around);
  const isSingle = type?.ins[name] !== undefined && !type.ins[name].multi;
  const isEvent = (end: string) => portAt(flow, end, "from", around)?.port.startsWith("events.");
  const isCalling = portAt(flow, from, "from", around)?.port.startsWith("callers.");
  const isReplaced = (link: { from: string; to: string }) =>
    isCalling ? link.from === from : isSingle && !isEvent(from) && link.to === to && !isEvent(link.from);
  const replaced = links.filter(([, link]) => isReplaced(link));
  let number = links.length + 1;
  while (Object.hasOwn(flow.links ?? {}, `l${number}`)) number++;
  return {
    links: { ...Object.fromEntries(replaced.map(([id]) => [id, null])), [`l${number}`]: { from, to } },
  };
}

/** Why two ports cannot be linked, or null if they can. */
export function obstacle(flow: FlowContent, from: string, to: string, around: Surroundings): string | null {
  const [source, target] = [portAt(flow, from, "from", around), portAt(flow, to, "to", around)];
  if (!source || !target) return "The device is not known, so its ports cannot be checked";
  // A link that would be replaced does not count.
  const { links } = connect(flow, from, to, around) ?? {};
  const kept = Object.entries(flow.links ?? {}).filter(([id]) => links?.[id] !== null);
  const types = linkTypesOf({ ...flow, links: Object.fromEntries(kept) }, around);
  const problem = types.link("new", source, target);
  return problem && explainRefusal(source, target, problem);
}

function portAt(flow: FlowContent, end: string, side: Side, around: Surroundings) {
  const { node: object, name } = splitEnd(end);
  const type = flow.nodes?.[object] && typeOfNode(flow.nodes[object], around);
  const port = type && findPort(type, name, side);
  return type && port ? { object, type, port } : undefined;
}

/** False if a deploy would change what the flow does. Moving a node does not. */
export function isDeployed(draft: FlowContent, active: FlowContent | null): boolean {
  const ids = (flow: FlowContent) => Object.keys(flow.nodes ?? {});
  return (
    active !== null &&
    ids(draft).length === ids(active).length &&
    ids(draft).every((id) => isSameNode(draft.nodes![id], active.nodes?.[id])) &&
    isEqual(draft.links ?? {}, active.links ?? {})
  );
}

// --- Versions. A node keeps the one that it has until somebody updates it. ---

/** "time.Delay@2" is the second version of "time.Delay". */
export function splitType(type: string): { name: string; version: number } {
  const at = type.lastIndexOf("@");
  return { name: type.slice(0, at), version: Number(type.slice(at + 1)) };
}

/** "function.Average v2", for people. */
export function versionText(type: string): string {
  const { name, version } = splitType(type);
  return name && version ? `${name} v${version}` : type;
}

/** Flows can still use old versions of a type, but only the newest one is for new nodes. */
export function newestOnly<T extends { type: string }>(offers: readonly T[]): T[] {
  const newest = new Map<string, number>();
  for (const { type } of offers) {
    const { name, version } = splitType(type);
    newest.set(name, Math.max(version, newest.get(name) ?? 0));
  }
  return offers.filter(({ type }) => newest.get(splitType(type).name) === splitType(type).version);
}

/** The categories of the built-in node types, in the order of the palette. Others come after them. */
const CATEGORIES = ["Logic", "Values", "Events", "Time", "Display"];

export function compareCategories(a: string, b: string): number {
  const placeOf = (category: string) => (CATEGORIES.includes(category) ? CATEGORIES.indexOf(category) : CATEGORIES.length);
  return placeOf(a) - placeOf(b) || a.localeCompare(b);
}

/** The newest type that a node could be updated to, or undefined if it has that already. */
export function newerType(type: string, offers: readonly { type: string }[]): string | undefined {
  const { name, version } = splitType(type);
  const newest = newestOnly(offers.filter((offer) => splitType(offer.type).name === name))[0];
  return newest && splitType(newest.type).version > version ? newest.type : undefined;
}

/** Gives nodes with an earlier version this one: all of them, or only one. Null if there are none. */
export function updateNodes(flow: FlowContent, type: ResolvedType, only?: string): Change | null {
  const isOlder = ({ create = "" }: FlowNode) => {
    const { name, version } = splitType(create);
    return name === type.name && version < type.version;
  };
  const found = Object.entries(flow.nodes ?? {}).filter(([id, node]) => isOlder(node) && (only ?? id) === id);
  const nodes = found.map(([id, { ins = {} }]) => {
    // The editor does not show settings that the type does not have, so nobody could remove them.
    const lost = Object.entries(ins).filter(([port, value]) => !type.ins[port] || checkValue(type.ins[port], value));
    const settings = lost.length > 0 && { ins: Object.fromEntries(lost.map(([port]) => [port, null])) };
    return [id, { create: type.id, ...settings }];
  });
  return nodes.length > 0 ? { nodes: Object.fromEntries(nodes) } : null;
}

// --- Functions and scripts. A form has a row for each port. ---

export interface PortRow {
  name: string;
  /** One of PORT_KINDS, or OTHER for a type that was made in another way. */
  kind: string;
  description?: string;
  /** For OTHER, what it was when the form was opened. */
  def?: unknown;
}
export const PORT_KINDS: Record<string, string> = {
  number: "number",
  boolean: "on or off",
  string: "text",
  time: "time",
  duration: "duration",
  color: "color",
  any: "anything",
};
export const OTHER = "other";

export function kindOf(def: unknown): string {
  return typeof def === "string" && Object.hasOwn(PORT_KINDS, def) ? def : OTHER;
}

export function rowsOf(ports: Record<string, unknown>): PortRow[] {
  return Object.entries(ports).map(([name, def]) => {
    if (!isPlainObject(def) || typeof def.description !== "string") return rowOf(name, def);
    const { description, ...others } = def;
    // With nothing but a type, it is the same as the name of the type.
    const isSimple = Object.keys(others).length === 1 && kindOf(others.type) !== OTHER;
    return { ...rowOf(name, isSimple ? others.type : others), description };
  });
}

function rowOf(name: string, def: unknown): PortRow {
  const kind = kindOf(def);
  return { name, kind, ...(kind === OTHER && { def }) };
}

/** The opposite of `rowOf`. */
function defOf({ kind, def, description = "" }: PortRow): Json {
  const type = (kind === OTHER ? def : kind) as Json;
  if (!description.trim()) return type;
  return { ...(isPlainObject(type) ? type : { type }), description: description.trim() } as Json;
}

/** An event, a call or a call output. All have any number of named values. */
export interface GroupRow {
  name: string;
  /** The data of an event, or the arguments of a call. */
  values: PortRow[];
  /** What a call or a call output returns. An event has none. */
  results: PortRow[];
  /** How long a call may take, if that is not the usual time. */
  seconds?: number | "";
  description?: string;
  /** What the form does not show, such as a label. */
  others: Record<string, unknown>;
}

/** The values of an event are in "data", and those of a call or a call output in "args". */
export function groupRowsOf(ports: Record<string, unknown>, values: "data" | "args"): GroupRow[] {
  return Object.entries(ports).map(([name, def]) => {
    const { [values]: fields = {}, result = {}, seconds, description, ...others } = def as Record<string, unknown>;
    return {
      name,
      values: rowsOf(fields as Record<string, unknown>),
      results: rowsOf(result as Record<string, unknown>),
      ...(typeof seconds === "number" && { seconds }),
      ...(typeof description === "string" && { description }),
      others,
    };
  });
}

export function portsOfGroups(rows: readonly GroupRow[], values: "data" | "args"): Record<string, Json> | string {
  const result: Record<string, Json> = {};
  for (const { name: given, values: fields, results, seconds, description = "", others } of rows) {
    const name = given.trim();
    if (!name) continue;
    if (Object.hasOwn(result, name)) return doubleText(name);
    const [ports, returned] = [portsOfRows(fields), portsOfRows(results)];
    if (typeof ports === "string") return `${name}: ${ports}`;
    if (typeof returned === "string") return `${name}: ${returned}`;
    const text = description.trim();
    result[name] = {
      ...others,
      ...(text && { description: text }),
      ...(seconds && { seconds }),
      ...(Object.keys(ports).length > 0 && { [values]: ports }),
      ...(Object.keys(returned).length > 0 && { result: returned }),
    } as Json;
  }
  return result;
}

const doubleText = (name: string) => `There are two with the name "${name}"`;

/** A text tells what is wrong. Rows without a name do not count. */
export function portsOfRows(rows: readonly PortRow[]): Record<string, Json> | string {
  const named = rows.map((row) => ({ ...row, name: row.name.trim() })).filter(({ name }) => name);
  const double = named.find(({ name }, index) => named.findIndex((other) => other.name === name) < index);
  if (double) return doubleText(double.name);
  return Object.fromEntries(named.map((row) => [row.name, defOf(row)]));
}
