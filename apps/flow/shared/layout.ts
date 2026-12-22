// Where nodes are, and how large. The editor draws them by this, and the flow server places the nodes
// that an agent adds.

import { type CallPort, isEqual, type Port, type PortType, type ResolvedType } from "@mixion/core";
import { type FlowContent, type FlowNode, splitEnd, type Surroundings, typeOfNode } from "./flow";

// The same numbers are used in the styles of NodeCard.
export const NODE_WIDTH = 220;
/** For a node that shows a text or a list. */
const WIDE_NODE = 320;
/** Somebody can make a node smaller or larger than it is from the start. */
const NARROWEST = 160;
const LARGEST = 2000;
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

/** An input and an output can have the same name, so the side is needed to tell them apart. */
export const portKey = (side: Side, end: string): string => `${side} ${end}`;

export interface PortPlace {
  /** The short name, which a flow uses. */
  name: string;
  /** The full name, such as "outs.on". Empty for a device that is not known. */
  port: string;
  /** For inputs and outputs. */
  type?: PortType;
}

export type NodePorts = Record<Side, PortPlace[]>;

/** The ports on each side of a node: it receives on the left, and sends on the right. */
export function portsOf(id: string, flow: FlowContent, around: Surroundings): NodePorts {
  const node = flow.nodes?.[id];
  const type = node && typeOfNode(node, around);
  if (!type) return { from: usedPorts(id, flow, "from"), to: usedPorts(id, flow, "to") };
  const hidden = new Set(detailsOf(id, flow, type).filter(({ isShown }) => !isShown).map(({ port }) => port));
  // An object that exists has its settings as inputs, but not what it is made of, such as the tiles of a dashboard.
  const isShown = (kind: string, name: string, port: Port) =>
    kind === "ins" ? !port.setting || (node.object && !port.edit) || isShownSetting(flow, id, name) : !hidden.has(`${kind}.${name}`);
  const values = (kind: "ins" | "outs"): PortPlace[] =>
    Object.entries(type[kind])
      .filter(([name, port]) => isShown(kind, name, port))
      .map(([name, port]) => ({ name, port: `${kind}.${name}`, type: port }));
  const others = (kind: "events" | "calls" | "callers"): PortPlace[] =>
    Object.keys(type[kind])
      .map((name) => ({ name, port: `${kind}.${name}` }))
      .filter(({ port }) => !hidden.has(port));
  return { from: [...values("outs"), ...others("events"), ...others("callers")], to: [...values("ins"), ...others("calls")] };
}

/** A setting is only an input on the node if somebody has chosen that, or has linked it. */
export function isShownSetting({ nodes, links = {} }: FlowContent, id: string, name: string): boolean {
  const isLinked = Object.values(links).some(({ to }) => to === `${id}.${name}`);
  return isLinked || (nodes?.[id]?.shown?.includes(name) ?? false);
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
  return (["outs", "events", "callers", "calls"] as const).flatMap((kind) =>
    Object.entries(type[kind])
      .filter(([, { detail }]) => detail)
      .map(([name]) => {
        const port = `${kind}.${name}`;
        const isLinked = ends.some((link) => link[kind === "calls" ? "to" : "from"] === `${id}.${name}`);
        return { port, isLinked, isShown: isLinked || chosen.includes(port) };
      }),
  );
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

export interface Limits extends Size {
  /** What it has when nobody has chosen a width. */
  normalWidth: number;
  /** It shows something that can use more height, such as a graph or a long text. */
  canGrow: boolean;
}

/** The least size of a node with its ports, the line that shows more ports, its controls, and its own area. */
export function limitsOf(id: string, flow: FlowContent, around: Surroundings): Limits {
  const node = flow.nodes?.[id];
  const type = node && typeOfNode(node, around);
  const { buttons, others } = controlsOf(type);
  const heights = [...others.map(({ height }) => height), ...(buttons.length > 0 ? [LINE] : [])];
  const controls = heights.length > 0 ? heights.reduce((sum, height) => sum + height, 8) : 0;
  const more = type && detailsOf(id, flow, type).some(({ isLinked }) => !isLinked) ? MORE_HEIGHT : 0;
  const area = type && around.areaOf?.(type.id);
  const isWide = !!area || others.some(({ isLarge, kind }) => isLarge || kind === "form");
  return {
    width: Math.max(isWide ? NODE_WIDTH : NARROWEST, area?.width ?? 0),
    normalWidth: Math.max(isWide ? WIDE_NODE : NODE_WIDTH, area?.width ?? 0),
    height: heightOf(portsOf(id, flow, around)) + controls + more + (area ? area.height + AREA_SPACE : 0),
    canGrow: !!area || others.some(({ isLarge }) => isLarge),
  };
}

/** The size that somebody has chosen, as far as it is possible. */
export function sizeOf(id: string, flow: FlowContent, around: Surroundings): Size {
  const [, , width, height = 0] = flow.layout?.[id] ?? [];
  const least = limitsOf(id, flow, around);
  return {
    width: Math.min(LARGEST, Math.max(least.width, width ?? least.normalWidth)),
    height: least.canGrow ? Math.min(LARGEST, Math.max(least.height, height)) : least.height,
  };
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

export const toGrid = (value: number): number => Math.round(value / GRID) * GRID;

export function positionOf(flow: FlowContent, id: string): Point {
  const [x = 0, y = 0] = flow.layout?.[id] ?? [];
  return { x, y };
}

/** The entry of a node in the layout with another place, and the size that it has. */
export const withPosition = (flow: FlowContent, id: string, { x, y }: Point): number[] => [x, y, ...(flow.layout?.[id] ?? []).slice(2)];

/** Moves a new node down until it does not cover another one. `flow` has both already. */
export function freePlace(flow: FlowContent, newId: string, { x, y }: Point, around: Surroundings): Point {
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

/** What a node shows makes no difference to what it does. */
export function isSameNode(a: FlowNode | undefined, b: FlowNode | undefined): boolean {
  const { shown: _, ...first } = a ?? {};
  const { shown: __, ...second } = b ?? {};
  return isEqual(first, second);
}

/** Between a node and the one that follows it. */
const COLUMN_GAP = 80;

/** Gives a place to the nodes without one, from left to right as the links go. The others stay. */
export function withPlaces(flow: FlowContent, around: Surroundings): FlowContent {
  const ends = Object.values(flow.links ?? {}).map(({ from, to }) => ({ from: splitEnd(from).node, to: splitEnd(to).node }));
  const layout = { ...flow.layout };
  const missing = new Set(Object.keys(flow.nodes ?? {}).filter((id) => !layout[id]));
  /** Only what has a place can be in the way. */
  const placed = (id: string): FlowContent => ({
    ...flow,
    nodes: Object.fromEntries(Object.entries(flow.nodes ?? {}).filter(([other]) => other === id || layout[other])),
    layout,
  });
  while (missing.size > 0) {
    const waits = (id: string) => ends.some(({ from, to }) => to === id && from !== id && missing.has(from));
    // In a loop, all of them wait for each other, so any of them can be the first.
    const id = [...missing].find((id) => !waits(id)) ?? [...missing][0]!;
    missing.delete(id);
    const before = ends.filter(({ from, to }) => to === id && layout[from]).map(({ from }) => from);
    const after = ends.filter(({ from, to }) => from === id && layout[to]).map(({ to }) => to);
    const place = { x: 0, y: 0 };
    if (before.length > 0) {
      place.x = Math.max(...before.map((other) => positionOf(placed(other), other).x + sizeOf(other, flow, around).width)) + COLUMN_GAP;
      place.y = Math.min(...before.map((other) => positionOf(placed(other), other).y));
    } else if (after.length > 0) {
      place.x = Math.min(...after.map((other) => positionOf(placed(other), other).x)) - COLUMN_GAP - sizeOf(id, flow, around).width;
      place.y = Math.min(...after.map((other) => positionOf(placed(other), other).y));
    }
    const { x, y } = freePlace(placed(id), id, place, around);
    layout[id] = [x, y];
  }
  return { ...flow, layout };
}
