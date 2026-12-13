// The parts of the editor that can be tested without a browser.

import { checkValue, isEqual, type Json, type Port, type PortType, type ResolvedType } from "@mixion/core";
import { newId } from "@mixion/ui/text";
import {
  findPort,
  type FlowContent,
  type FlowNode,
  linkTypesOf,
  splitEnd,
  type Surroundings,
  typeOfNode,
} from "../shared/flow";

// --- Where things are. The same numbers are used in the styles of NodeCard. ---

export const NODE_WIDTH = 220;
export const HEADER_HEIGHT = 46;
export const ROW_HEIGHT = 26;
const GRID = 10;
/** Between a new node and those that were there. */
const GAP = 20;

export interface Point {
  x: number;
  y: number;
}

export type Side = "from" | "to";

/** An in and an out can have the same name, so the side is needed to tell them apart. */
export const portKey = (side: Side, end: string): string => `${side} ${end}`;

export interface PortPlace {
  /** The short name, which a flow uses. */
  name: string;
  /** The full name, such as "outs.on". Empty for a device that is not known. */
  port: string;
  /** For ins and outs. */
  type?: PortType;
}

export type NodePorts = Record<Side, PortPlace[]>;

/** The ports on each side of a node: it receives on the left, and sends on the right. */
export function portsOf(id: string, flow: FlowContent, around: Surroundings): NodePorts {
  const node = flow.nodes?.[id];
  const type = node && typeOfNode(node, around);
  if (!type) return { from: usedPorts(id, flow, "from"), to: usedPorts(id, flow, "to") };
  const isShown = ([name, port]: [string, Port]) => !port.setting || node.object || isShownSetting(flow, id, name);
  const values = (kind: "ins" | "outs"): PortPlace[] =>
    Object.entries(type[kind])
      .filter(isShown)
      .map(([name, port]) => ({ name, port: `${kind}.${name}`, type: port }));
  const others = (kind: "events" | "calls"): PortPlace[] =>
    Object.keys(type[kind]).map((name) => ({ name, port: `${kind}.${name}` }));
  return { from: [...values("outs"), ...others("events")], to: [...values("ins"), ...others("calls")] };
}

/** A setting is only an input on the node if somebody has chosen that, or has linked it. */
export function isShownSetting({ nodes, links = {} }: FlowContent, id: string, name: string): boolean {
  const isLinked = Object.values(links).some(({ to }) => to === `${id}.${name}`);
  return isLinked || (nodes?.[id]?.shown?.includes(name) ?? false);
}

export function showSetting({ nodes }: FlowContent, id: string, name: string, isShown: boolean): Change {
  const others = (nodes?.[id]?.shown ?? []).filter((other) => other !== name);
  const shown = isShown ? [...others, name] : others;
  return { nodes: { [id]: { shown: shown.length > 0 ? shown : null } } };
}

/** For a device that is not known, all that can be shown are the ports with links. */
function usedPorts(id: string, flow: FlowContent, side: Side): PortPlace[] {
  const ends = Object.values(flow.links ?? {}).map((link) => splitEnd(link[side]));
  const names = new Set(ends.filter(({ node }) => node === id).map(({ name }) => name));
  return [...names].map((name) => ({ name, port: "" }));
}

export function heightOf(ports: NodePorts): number {
  return HEADER_HEIGHT + Math.max(ports.from.length, ports.to.length, 1) * ROW_HEIGHT + 6;
}

/** Where a line ends, seen from the corner of the node. */
export function anchor(ports: NodePorts, name: string, side: Side): Point {
  const row = Math.max(
    0,
    ports[side].findIndex((port) => port.name === name),
  );
  return { x: side === "from" ? NODE_WIDTH : 0, y: HEADER_HEIGHT + (row + 0.5) * ROW_HEIGHT };
}

export function curve(from: Point, to: Point): string {
  const bend = Math.max(40, Math.min(160, Math.abs(to.x - from.x) / 2));
  return `M${from.x} ${from.y} C${from.x + bend} ${from.y} ${to.x - bend} ${to.y} ${to.x} ${to.y}`;
}

export const toGrid = (value: number): number => Math.round(value / GRID) * GRID;

export function positionOf(flow: FlowContent, id: string): Point {
  const [x = 0, y = 0] = flow.layout?.[id] ?? [];
  return { x, y };
}

/** Moves a new node down until it does not cover another one. `flow` has both already. */
function freePlace(flow: FlowContent, newId: string, { x, y }: Point, around: Surroundings): Point {
  const height = (id: string) => heightOf(portsOf(id, flow, around));
  const place = { x: toGrid(x), y: toGrid(y) };
  const others = Object.keys(flow.nodes ?? {})
    .filter((id) => id !== newId)
    .map((id) => ({ ...positionOf(flow, id), height: height(id) }))
    .filter((other) => Math.abs(other.x - place.x) < NODE_WIDTH + GAP)
    .sort((a, b) => a.y - b.y);
  for (const other of others) {
    const isCovered = place.y < other.y + other.height + GAP && other.y < place.y + height(newId) + GAP;
    if (isCovered) place.y = Math.ceil((other.y + other.height + GAP) / GRID) * GRID;
  }
  return place;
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

/** Makes a link. An in that follows a value follows the new one instead. Events are added. */
export function connect(flow: FlowContent, from: string, to: string, around: Surroundings): Change | null {
  const links = Object.entries(flow.links ?? {});
  if (links.some(([, link]) => link.from === from && link.to === to)) return null;
  const { node, name } = splitEnd(to);
  const type = flow.nodes?.[node] && typeOfNode(flow.nodes[node], around);
  const isSingle = type?.ins[name] !== undefined && !type.ins[name].multi;
  const isEvent = (end: string) => portAt(flow, end, "from", around)?.port.startsWith("events.");
  const replaced = isSingle && !isEvent(from) ? links.filter(([, link]) => link.to === to && !isEvent(link.from)) : [];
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
  return problem && [problem.path, problem.message].filter(Boolean).join(" ");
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

/** What a node shows makes no difference to what it does. */
export function isSameNode(a: FlowNode | undefined, b: FlowNode | undefined): boolean {
  const { shown: _, ...first } = a ?? {};
  const { shown: __, ...second } = b ?? {};
  return isEqual(first, second);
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

// --- Function blocks and scripts. A form has a row for each port. ---

export interface PortRow {
  name: string;
  /** One of PORT_KINDS, or OTHER for a type that was made in another way. */
  kind: string;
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
  return Object.entries(ports).map(([name, def]) => rowOf(name, kindOf(def), def));
}

const rowOf = (name: string, kind: string, def: unknown): PortRow => ({ name, kind, ...(kind === OTHER && { def }) });

/** An event or a call. Both have any number of named values. */
export interface GroupRow {
  name: string;
  values: PortRow[];
  /** What the form does not show, such as a description. */
  others: Record<string, unknown>;
}

/** The values of an event are in "data", and those of a call in "args". */
export function groupRowsOf(ports: Record<string, unknown>, values: "data" | "args"): GroupRow[] {
  return Object.entries(ports).map(([name, def]) => {
    const { [values]: fields = {}, ...others } = def as Record<string, Record<string, unknown>>;
    return { name, values: rowsOf(fields), others };
  });
}

export function portsOfGroups(rows: readonly GroupRow[], values: "data" | "args"): Record<string, Json> | string {
  const result: Record<string, Json> = {};
  for (const { name: given, values: fields, others } of rows) {
    const name = given.trim();
    if (!name) continue;
    if (Object.hasOwn(result, name)) return doubleText(name);
    const ports = portsOfRows(fields);
    if (typeof ports === "string") return `${name}: ${ports}`;
    result[name] = { ...others, ...(Object.keys(ports).length > 0 && { [values]: ports }) } as Json;
  }
  return result;
}

const doubleText = (name: string) => `There are two with the name "${name}"`;

/** A text tells what is wrong. Rows without a name do not count. */
export function portsOfRows(rows: readonly PortRow[]): Record<string, Json> | string {
  const named = rows.map((row) => ({ ...row, name: row.name.trim() })).filter(({ name }) => name);
  const double = named.find(({ name }, index) => named.findIndex((other) => other.name === name) < index);
  if (double) return doubleText(double.name);
  return Object.fromEntries(named.map(({ name, kind, def }) => [name, kind === OTHER ? (def as Json) : kind]));
}

/** "Hall light" becomes "hall-light", which can be the key of a flow. */
export function newKey(name: string, isTaken: (key: string) => boolean): string {
  const plain = name.normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const key = (plain.toLowerCase().match(/[a-z0-9]+/g)?.join("-") ?? "flow").slice(0, 40);
  if (!isTaken(key)) return key;
  for (let number = 2; ; number++) if (!isTaken(`${key}-${number}`)) return `${key}-${number}`;
}
