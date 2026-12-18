// The parts of the editor that can be tested without a browser.

import { type CallPort, checkValue, isEqual, isPlainObject, type Json, own, type Port, type PortType, type ResolvedType } from "@mixion/core";
import { describeType, newId } from "@mixion/ui/text";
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
/** For a node that shows a text or a list. */
const WIDE_NODE = 320;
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
  const hidden = new Set(detailsOf(id, flow, type).filter(({ isShown }) => !isShown).map(({ port }) => port));
  const isShown = (kind: string, name: string, port: Port) =>
    kind === "ins" ? !port.setting || node.object || isShownSetting(flow, id, name) : !hidden.has(`${kind}.${name}`);
  const values = (kind: "ins" | "outs"): PortPlace[] =>
    Object.entries(type[kind])
      .filter(([name, port]) => isShown(kind, name, port))
      .map(([name, port]) => ({ name, port: `${kind}.${name}`, type: port }));
  const others = (kind: "events" | "calls"): PortPlace[] =>
    Object.keys(type[kind])
      .map((name) => ({ name, port: `${kind}.${name}` }))
      .filter(({ port }) => !hidden.has(port));
  return { from: [...values("outs"), ...others("events")], to: [...values("ins"), ...others("calls")] };
}

/** What a port is for, and what fits it, such as "How long it runs" and "number". */
export function hintOf(type: ResolvedType | undefined, port: string): string {
  const at = port.indexOf(".");
  const [kind, name] = [port.slice(0, at), port.slice(at + 1)];
  if (!type || !["ins", "outs", "events", "calls"].includes(kind)) return "";
  const found = own(type[kind as "ins"] as Record<string, Port>, name);
  if (!found) return "";
  const fits = kind === "events" ? "event" : kind === "calls" ? "call" : describeType(found);
  return [found.description, `${found.label ?? name}: ${fits}`].filter(Boolean).join("\n");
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

export interface Detail {
  /** The full name, such as "outs.speed". `shown` has these, and the short names of settings. */
  port: string;
  isShown: boolean;
  /** A port with a link is always shown. */
  isLinked: boolean;
}

/** The ports that are left out until somebody asks for them. */
export function detailsOf(id: string, { nodes, links = {} }: FlowContent, type: ResolvedType): Detail[] {
  const chosen = nodes?.[id]?.shown ?? [];
  const ends = Object.values(links);
  return (["outs", "events", "calls"] as const).flatMap((kind) =>
    Object.entries(type[kind])
      .filter(([, { detail }]) => detail)
      .map(([name]) => {
        const port = `${kind}.${name}`;
        const isLinked = ends.some((link) => link[kind === "calls" ? "to" : "from"] === `${id}.${name}`);
        return { port, isLinked, isShown: isLinked || chosen.includes(port) };
      }),
  );
}

/** Shows or hides some of the details of a node. */
export function showDetails({ nodes }: FlowContent, id: string, ports: readonly string[], isShown: boolean): Change {
  const others = (nodes?.[id]?.shown ?? []).filter((other) => !ports.includes(other));
  const shown = isShown ? [...others, ...ports] : others;
  return { nodes: { [id]: { shown: shown.length > 0 ? shown : null } } };
}

// --- Controls on a node (DESIGN 11.7) ---

export interface ControlPlace {
  /** The full name, such as "calls.send". */
  port: string;
  name: string;
  kind: "button" | "form" | "in" | "out" | "log";
  type: Port | CallPort;
  height: number;
  /** It has room for a long text or a list. */
  isLarge: boolean;
}
export interface Controls {
  /** They share one line. */
  buttons: ControlPlace[];
  others: ControlPlace[];
}

const LINE = 34;
const LARGE = 130;
const SMALL_TYPES = ["boolean", "integer", "number", "enum", "time", "color", "ref"];
/** Types that this editor shows in its own way. */
const LOG = "logic.Log";

/** What the type has marked with `control`. */
export function controlsOf(type: ResolvedType | undefined): Controls {
  if (!type) return { buttons: [], others: [] };
  const find = <P extends Port | CallPort>(kind: "ins" | "outs" | "calls", how: (port: P) => [ControlPlace["kind"], number]) =>
    Object.entries(type[kind] as unknown as Record<string, P>)
      .filter(([, port]) => port.control)
      .map(([name, port]): ControlPlace => {
        const [look, height] = how(port);
        return { port: `${kind}.${name}`, name, type: port, kind: look, height, isLarge: height === LARGE };
      });
  const isSmall = ({ type }: Port) => SMALL_TYPES.includes(type);
  const calls = find<CallPort>("calls", ({ args }) => {
    const count = Object.keys(args).length;
    return count === 0 ? ["button", LINE] : ["form", count === 1 ? LINE : (count + 1) * LINE];
  });
  const log: ControlPlace[] =
    type.name === LOG ? [{ port: "ins.input", name: "input", kind: "log", type: type.ins.input!, height: LARGE, isLarge: true }] : [];
  return {
    buttons: calls.filter(({ kind }) => kind === "button"),
    others: [
      ...find<Port>("ins", (port) => ["in", isSmall(port) || port.type === "string" ? LINE : LARGE]),
      ...calls.filter(({ kind }) => kind === "form"),
      ...find<Port>("outs", (port) => ["out", isSmall(port) ? LINE : LARGE]),
      ...log,
    ],
  };
}

export interface Size {
  width: number;
  height: number;
}
const MORE_HEIGHT = 24;
/** Around what a plugin shows. */
const AREA_SPACE = 12;

/** The size of a node with its ports, the line that shows more ports, its controls, and its own area. */
export function sizeOf(id: string, flow: FlowContent, around: Surroundings): Size {
  const node = flow.nodes?.[id];
  const type = node && typeOfNode(node, around);
  const { buttons, others } = controlsOf(type);
  const heights = [...others.map(({ height }) => height), ...(buttons.length > 0 ? [LINE] : [])];
  const controls = heights.length > 0 ? heights.reduce((sum, height) => sum + height, 8) : 0;
  const more = type && detailsOf(id, flow, type).some(({ isLinked }) => !isLinked) ? MORE_HEIGHT : 0;
  const area = type && around.areaOf?.(type.id);
  const isWide = area || others.some(({ isLarge, kind }) => isLarge || kind === "form");
  return {
    width: Math.max(isWide ? WIDE_NODE : NODE_WIDTH, area?.width ?? 0),
    height: heightOf(portsOf(id, flow, around)) + controls + more + (area ? area.height + AREA_SPACE : 0),
  };
}

/** The time until something happens, such as "1:05". */
export function formatRemaining(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60];
  const two = (value: number) => String(value).padStart(2, "0");
  if (seconds < 60) return `${seconds} s`;
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`;
}

/** How to show a value whose port can have any type. */
export function typeOfValue(type: PortType | undefined, value: Json | undefined): PortType {
  if (type && type.type !== "any" && !type.type.startsWith("$")) return type;
  return { type: ["boolean", "number", "string"].includes(typeof value) ? typeof value : "any" } as PortType;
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

export const toGrid = (value: number): number => Math.round(value / GRID) * GRID;

export function positionOf(flow: FlowContent, id: string): Point {
  const [x = 0, y = 0] = flow.layout?.[id] ?? [];
  return { x, y };
}

/** Moves a new node down until it does not cover another one. `flow` has both already. */
function freePlace(flow: FlowContent, newId: string, { x, y }: Point, around: Surroundings): Point {
  const size = (id: string) => sizeOf(id, flow, around);
  const own = size(newId);
  const place = { x: toGrid(x), y: toGrid(y) };
  const others = Object.keys(flow.nodes ?? {})
    .filter((id) => id !== newId)
    .map((id) => ({ ...positionOf(flow, id), ...size(id) }))
    .filter((other) => place.x < other.x + other.width + GAP && other.x < place.x + own.width + GAP)
    .sort((a, b) => a.y - b.y);
  for (const other of others) {
    const isCovered = place.y < other.y + other.height + GAP && other.y < place.y + own.height + GAP;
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

/** An event or a call. Both have any number of named values. */
export interface GroupRow {
  name: string;
  values: PortRow[];
  description?: string;
  /** What the form does not show, such as a label. */
  others: Record<string, unknown>;
}

/** The values of an event are in "data", and those of a call in "args". */
export function groupRowsOf(ports: Record<string, unknown>, values: "data" | "args"): GroupRow[] {
  return Object.entries(ports).map(([name, def]) => {
    const { [values]: fields = {}, description, ...others } = def as Record<string, unknown>;
    const text = typeof description === "string" && { description };
    return { name, values: rowsOf(fields as Record<string, unknown>), ...text, others };
  });
}

export function portsOfGroups(rows: readonly GroupRow[], values: "data" | "args"): Record<string, Json> | string {
  const result: Record<string, Json> = {};
  for (const { name: given, values: fields, description = "", others } of rows) {
    const name = given.trim();
    if (!name) continue;
    if (Object.hasOwn(result, name)) return doubleText(name);
    const ports = portsOfRows(fields);
    if (typeof ports === "string") return `${name}: ${ports}`;
    const text = description.trim();
    result[name] = { ...others, ...(text && { description: text }), ...(Object.keys(ports).length > 0 && { [values]: ports }) } as Json;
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

/** "Hall light" becomes "hall-light", which can be the key of a flow. */
export function newKey(name: string, isTaken: (key: string) => boolean): string {
  const plain = name.normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const key = (plain.toLowerCase().match(/[a-z0-9]+/g)?.join("-") ?? "flow").slice(0, 40);
  if (!isTaken(key)) return key;
  for (let number = 2; ; number++) if (!isTaken(`${key}-${number}`)) return `${key}-${number}`;
}
