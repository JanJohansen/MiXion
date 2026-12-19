// What a tile shows of an object, which is decided from its type (DESIGN 14.16).

import { isStream, type Port, type ResolvedType } from "@mixion/core";
import { newId } from "@mixion/ui/text";
import { type Cell, COLUMNS, freeCell, type Grid, readGrid, writeCell } from "./grid";

export type TileKind = "object" | "value" | "scenes" | "talk" | "area" | "graph" | "button" | "text";
export interface TileContent {
  kind: string;
  object?: string;
  /** Of the object. For a button or a text it is of the dashboard, see `flowPorts`. */
  port?: string;
  /** For a graph: each line, such as "garden/sensor#outs.temperature". */
  ports?: string[];
  hours?: number;
  name?: string;
  icon?: string;
}
export interface Content {
  look?: "grid" | "free";
  tiles?: Record<string, TileContent>;
  grid?: Record<string, number[]>;
  free?: Record<string, number[]>;
}

/** What a flow decides: the kinds of tiles that are ports of the dashboard, and where. */
export const FLOW_KINDS = { button: "events", text: "ins" } as const;
export const isFlowKind = (kind: string): kind is keyof typeof FLOW_KINDS => Object.hasOwn(FLOW_KINDS, kind);
/** The ins and calls that every dashboard has. */
export const TAKEN = ["content", "rename", "press"];

const PORT = /^(events|ins)\.([A-Za-z][A-Za-z0-9]{0,63})$/;
export interface FlowPorts {
  ins: Record<string, { type: "any"; label: string; default: "" }>;
  events: Record<string, { label: string }>;
}
/** The ports that the tiles give a dashboard. The first tile with a port decides its label. */
export function flowPorts(tiles: Readonly<Record<string, TileContent>>): FlowPorts {
  const ports: FlowPorts = { ins: {}, events: {} };
  for (const { kind, port = "", name } of Object.values(tiles)) {
    const [, side, id = ""] = PORT.exec(port) ?? [];
    if (!isFlowKind(kind) || side !== FLOW_KINDS[kind] || TAKEN.includes(id) || Object.hasOwn(ports[FLOW_KINDS[kind]], id)) continue;
    const label = name?.trim() || id;
    if (kind === "button") ports.events[id] = { label };
    else ports.ins[id] = { type: "any", label, default: "" }; // One without a default could not be added later.
  }
  return ports;
}

/** A port for a new button or text. It keeps its name when the tile gets another, so that no link is lost. */
export function newPort(kind: keyof typeof FLOW_KINDS, name: string, tiles: Readonly<Record<string, TileContent>>): string {
  const used = Object.values(tiles).map(({ port = "" }) => port.split(".")[1]);
  return `${FLOW_KINDS[kind]}.${newId(name, (id) => TAKEN.includes(id) || used.includes(id), kind)}`;
}

/** What people use most comes first, where there is more than one. */
const FIRST = ["on", "value", "brightness", "position", "target", "temperature"];
const rank = (name: string) => (FIRST.includes(name) ? FIRST.indexOf(name) : FIRST.length);
const valuesIn = (ports: Record<string, Port>) =>
  Object.entries(ports)
    .filter(([, port]) => !isStream(port))
    .sort(([a], [b]) => rank(a) - rank(b));

export interface MainPorts {
  /** An in that is on or off. */
  toggle?: string;
  /** An in with a range, or with choices. */
  set?: string;
  /** Something that happens once, such as to press a button. */
  press?: string;
  /** What it tells. */
  show?: string;
}

export function mainPorts(type: ResolvedType): MainPorts {
  const ins = valuesIn(type.ins).filter(([, port]) => !port.setting);
  const hasRange = (port: Port) =>
    (port.type === "number" || port.type === "integer") && port.min !== undefined && port.max !== undefined;
  const toggle = ins.find(([, port]) => port.type === "boolean")?.[0];
  const set = ins.find(([, port]) => port.type === "enum" || hasRange(port))?.[0];
  const isPress = ([name, { args, control }]: [string, ResolvedType["calls"][string]]) =>
    (control || name === "press") && Object.keys(args).length === 0;
  const press = Object.entries(type.calls).find(isPress)?.[0];
  const show = valuesIn(type.outs).find(([name, port]) => !port.detail && name !== toggle && name !== set)?.[0];
  return { ...(toggle && { toggle }), ...(set && { set }), ...(press && { press }), ...(show && { show }) };
}

/** Outs that a tile can show alone: values, and pictures. */
export const shownOuts = (type: ResolvedType) =>
  Object.entries(type.outs).filter(([, port]) => !isStream(port) || port.type === "video");
/** What can be a line in a graph. */
export const numberOuts = (type: ResolvedType) =>
  Object.entries(type.outs).filter(([, port]) => port.type === "number" || port.type === "integer");

/** How large new tiles are, in cells. */
export const SIZES = { value: { w: 3, h: 2 }, graph: { w: 6, h: 4 }, button: { w: 3, h: 1 }, text: { w: 3, h: 2 } } as const;

/** Somebody can talk with it, so its settings are not what a tile is for. */
const isAgent = (type: ResolvedType) => type.lineage.includes("Agent@1");
/** Whether there is a tile for it, without what a plugin has made for its type. */
export const canShow = (type: ResolvedType): boolean =>
  isAgent(type) || shownOuts(type).length > 0 || Object.keys(mainPorts(type)).length > 0;

/** The tile that an object gets when it is chosen, and its size. */
export function suggest(type: ResolvedType, hasArea: boolean): { kind: TileKind; port: string; w: number; h: number } {
  if (type.lineage.includes("Scenes@1")) return { kind: "scenes", port: "", w: 6, h: 3 };
  if (isAgent(type)) return { kind: "talk", port: "", w: 4, h: 3 };
  if (hasArea) return { kind: "area", port: "", w: 6, h: 4 };
  const video = shownOuts(type).find(([, port]) => port.type === "video")?.[0];
  if (video) return { kind: "value", port: `outs.${video}`, w: 4, h: 4 };
  const { toggle, set, press, show } = mainPorts(type);
  if (!toggle && !set && !press && show) return { kind: "value", port: `outs.${show}`, w: 3, h: 2 };
  return { kind: "object", port: "", w: 3, h: 2 };
}

// --- The free layout ---

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const ROW = 64;
export const GAP = 12;
/** The width that one column has when a grid becomes a free layout, and the other way. */
const COLUMN = 92;
const SNAP = 4;
const LEAST = { w: 120, h: 60 };

export function fitBox({ x, y, w, h }: Box): Box {
  const round = (value: number) => Math.round((Number.isFinite(value) ? value : 0) / SNAP) * SNAP;
  return {
    x: Math.max(0, round(x)),
    y: Math.max(0, round(y)),
    w: Math.max(LEAST.w, round(w)),
    h: Math.max(LEAST.h, round(h)),
  };
}
const boxOf = ({ x, y, w, h }: Cell): Box =>
  fitBox({ x: x * COLUMN, y: y * (ROW + GAP), w: w * COLUMN - GAP, h: h * (ROW + GAP) - GAP });

/** Tiles without a place in the free layout have the one that they have in the grid. */
export function readFree(
  tiles: readonly string[],
  saved: Readonly<Record<string, readonly number[]>>,
  grid: Grid,
): Record<string, Box> {
  return Object.fromEntries(
    tiles.map((id) => {
      const [x, y, w, h] = saved[id]?.length === 4 ? saved[id] : [];
      return [id, h === undefined ? boxOf(grid[id]!) : fitBox({ x: x!, y: y!, w: w!, h })];
    }),
  );
}

/** Below all others, with the size that it has in the grid. */
export function boxBelow(boxes: Readonly<Record<string, Box>>, cell: Cell): Box {
  const lowest = Math.max(0, ...Object.values(boxes).map(({ y, h }) => y + h + GAP));
  return fitBox({ ...boxOf(cell), x: 0, y: lowest });
}

/** A free layout cannot fit a small page, so it becomes a grid there, with the same order. */
export function gridOf(boxes: Readonly<Record<string, Box>>): Grid {
  const cells = Object.entries(boxes).map(([id, { x, y, w, h }]) => {
    const size = [Math.min(COLUMNS, Math.round((w + GAP) / COLUMN)), Math.round((h + GAP) / (ROW + GAP))];
    return [id, [Math.round(x / COLUMN), Math.round(y / (ROW + GAP)), ...size]] as const;
  });
  return readGrid(Object.keys(boxes), Object.fromEntries(cells));
}

/** The first place with room for a new tile, in both layouts if the dashboard has a free one. */
export function placeNew({ look, tiles = {}, grid = {}, free = {} }: Content, w: number, h: number): { cell: number[]; box?: number[] } {
  const cells = readGrid(Object.keys(tiles), grid);
  const cell = freeCell(cells, w, h);
  return { cell: writeCell(cell), ...(look === "free" && { box: writeCell(boxBelow(readFree(Object.keys(tiles), free, cells), cell)) }) };
}
