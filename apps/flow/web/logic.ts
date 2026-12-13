// The parts of the editor that can be tested without a browser.

import { isEqual, type Json, type Port, type PortType } from "@mixion/core";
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

/** Flows can still use old versions of a type, but only the newest one is for new nodes. */
export function newestOnly<T extends { type: string }>(offers: readonly T[]): T[] {
  const split = (type: string) => [type.slice(0, type.lastIndexOf("@")), Number(type.split("@").at(-1))] as const;
  const newest = new Map<string, number>();
  for (const [name, version] of offers.map(({ type }) => split(type))) {
    newest.set(name, Math.max(version, newest.get(name) ?? 0));
  }
  return offers.filter(({ type }) => newest.get(split(type)[0]) === split(type)[1]);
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
/** For events and calls, which can carry one value. */
export const NOTHING = "nothing";
const CARRIED = "value";

export function kindOf(def: unknown): string {
  return typeof def === "string" && Object.hasOwn(PORT_KINDS, def) ? def : OTHER;
}

export function rowsOf(ports: Record<string, unknown>): PortRow[] {
  return Object.entries(ports).map(([name, def]) => rowOf(name, kindOf(def), def));
}

const rowOf = (name: string, kind: string, def: unknown): PortRow => ({ name, kind, ...(kind === OTHER && { def }) });

/** The same for events, whose fields are in "data", and calls, whose fields are in "args". */
export function carryingRowsOf(ports: Record<string, unknown>, fields: "data" | "args"): PortRow[] {
  return Object.entries(ports).map(([name, def]) => {
    const others = Object.keys(def as object).filter((key) => key !== fields);
    const carried = Object.entries((def as Record<string, object>)[fields] ?? {});
    if (others.length > 0 || carried.length > 1) return rowOf(name, OTHER, def);
    if (carried.length === 0) return rowOf(name, NOTHING, def);
    const [[field, type]] = carried as [[string, unknown]];
    return rowOf(name, field === CARRIED ? kindOf(type) : OTHER, def);
  });
}

export function carryingPortsOfRows(rows: readonly PortRow[], fields: "data" | "args"): Record<string, Json> | string {
  const ports = portsOfRows(rows);
  if (typeof ports === "string") return ports;
  const carry = (kind: Json): Json => {
    if (typeof kind !== "string") return kind; // As it was.
    return kind === NOTHING ? {} : { [fields]: { [CARRIED]: kind } };
  };
  return Object.fromEntries(Object.entries(ports).map(([name, kind]) => [name, carry(kind)]));
}

/** A text tells what is wrong. Rows without a name do not count. */
export function portsOfRows(rows: readonly PortRow[]): Record<string, Json> | string {
  const named = rows.map((row) => ({ ...row, name: row.name.trim() })).filter(({ name }) => name);
  const double = named.find(({ name }, index) => named.findIndex((other) => other.name === name) < index);
  if (double) return `There are two with the name "${double.name}"`;
  return Object.fromEntries(named.map(({ name, kind, def }) => [name, kind === OTHER ? (def as Json) : kind]));
}

// --- Files ---

export interface FlowFile {
  name: string;
  draft: FlowContent;
}
const FILE_VERSION = 1;

export function writeFlowFile({ name, draft }: FlowFile): string {
  return `${JSON.stringify({ mixion: "flow", version: FILE_VERSION, name, draft }, null, 2)}\n`;
}

/** The hub checks the draft itself, when the flow is created. */
export function readFlowFile(text: string): FlowFile {
  let file: Partial<Record<"mixion" | "version" | "name" | "draft", unknown>> | null = null;
  try {
    file = JSON.parse(text);
  } catch {
    // It is something else.
  }
  if (file?.mixion !== "flow" || typeof file.draft !== "object" || !file.draft) {
    throw new Error("This file does not contain a flow");
  }
  if (file.version !== FILE_VERSION) throw new Error("This file was made by a newer version of MiXion");
  return { name: String(file.name || "Flow"), draft: file.draft as FlowContent };
}

/** "Hall light" becomes "hall-light", which can be the key of a flow. */
export function newKey(name: string, isTaken: (key: string) => boolean): string {
  const plain = name.normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const key = (plain.toLowerCase().match(/[a-z0-9]+/g)?.join("-") ?? "flow").slice(0, 40);
  if (!isTaken(key)) return key;
  for (let number = 2; ; number++) if (!isTaken(`${key}-${number}`)) return `${key}-${number}`;
}

/** The types of scripts begin with a letter after "script.". */
export function newScriptName(name: string, isTaken: (name: string) => boolean): string {
  const start = /^\p{L}/u.test(name.trim()) ? name : `script ${name}`;
  return newKey(start, isTaken);
}
