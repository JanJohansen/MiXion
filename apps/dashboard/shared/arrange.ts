// Changes a dashboard by what its tiles should show, for programs such as agents (DESIGN 14.16). How
// each tile looks and where it is are worked out here.

import { MixionError, type ResolvedType } from "@mixion/core";
import { type Cell, place, readGrid, without, writeCell } from "./grid";
import { type Content, mainPorts, newPort, numberOuts, placeNew, shownOuts, SIZES, suggest, type TileContent } from "./tiles";

/** What is empty or left out stays as it is. */
export interface Wish {
  object?: string;
  port?: string;
  graph?: readonly string[];
  hours?: number;
  forFlows?: "none" | "button" | "text";
  name?: string;
  at?: readonly number[];
  size?: readonly number[];
}
interface Shown {
  tile: TileContent;
  w: number;
  h: number;
}
type TypeOf = (object: string) => ResolvedType | undefined;

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const USUAL_HOURS = 24;

export function arrange(content: Content, wishes: Readonly<Record<string, Wish>>, remove: readonly string[], typeOf: TypeOf): Content {
  const tiles = { ...content.tiles };
  let grid: Record<string, Cell> = readGrid(Object.keys(tiles), content.grid ?? {});
  const free = { ...content.free };
  const isFree = content.look === "free";
  for (const id of remove) {
    if (!Object.hasOwn(tiles, id)) throw wrong(`There is no tile "${id}" to remove`);
    delete tiles[id];
    grid = without(grid, id);
    delete free[id];
  }
  for (const [id, wish] of Object.entries(wishes)) {
    if (!ID.test(id)) throw wrong(`The id "${id}" must be letters, digits, _ and -`);
    const before = Object.hasOwn(tiles, id) ? tiles[id] : undefined;
    const shown = newLook(id, wish, before, tiles, typeOf);
    if (!shown && !before) throw wrong(`The tile "${id}" must have an object, a graph, a button or a text`);
    if (!before) {
      const { cell, box } = placeNew({ ...content, tiles, grid: cellsOf(grid), free }, shown!.w, shown!.h);
      const [x, y, w, h] = cell as [number, number, number, number];
      grid = { ...grid, [id]: { x, y, w, h } };
      if (box) free[id] = box;
    }
    const name = wish.name?.trim() || before?.name;
    tiles[id] = { ...(shown?.tile ?? before!), ...(name && { name }) };
    if (!wish.at?.length && !wish.size?.length) continue;
    if (isFree) throw wrong("The tiles of this dashboard are placed freely, so only people can move them. Leave out the place and the size");
    const [x = grid[id]!.x, y = grid[id]!.y] = wish.at ?? [];
    const [w = grid[id]!.w, h = grid[id]!.h] = wish.size ?? [];
    grid = place(grid, id, { x, y, w, h });
  }
  return { ...content, tiles, grid: cellsOf(grid), ...(Object.keys(free).length > 0 || content.free ? { free } : {}) };
}

/** Null if the tile shows what it did before. */
function newLook(id: string, wish: Wish, before: TileContent | undefined, tiles: Record<string, TileContent>, typeOf: TypeOf): Shown | null {
  const { object, port, graph = [], hours, name = "" } = wish;
  const forFlows = wish.forFlows === "none" ? undefined : wish.forFlows;
  if ([object, graph.length > 0, forFlows].filter(Boolean).length > 1) {
    throw wrong(`The tile "${id}" can only be one of these: an object, a graph, a button or a text`);
  }
  const typeIn = (object: string) => {
    const type = typeOf(object);
    if (!type) throw wrong(`The tile "${id}": there is no object "${object}"`);
    return type;
  };
  if (forFlows) {
    if (!name.trim() && !before?.name) throw wrong(`The tile "${id}" needs a name`);
    const isSame = before?.kind === forFlows && before.port;
    return { tile: { kind: forFlows, port: isSame || newPort(forFlows, name, tiles) }, ...SIZES[forFlows] };
  }
  if (graph.length > 0) {
    const ports = graph.map((line) => {
      const [object = "", port = ""] = line.split("#");
      return `${object}#outs.${outOf(id, object, port, numberOuts(typeIn(object)), "is a number")}`;
    });
    return { tile: { kind: "graph", ports, hours: hours || before?.hours || USUAL_HOURS }, ...SIZES.graph };
  }
  if (hours && before?.kind === "graph") return { tile: { ...before, hours }, ...SIZES.graph };
  const shows = object || (port ? before?.object : "");
  if (!shows) return null;
  const type = typeIn(shows);
  const outs = shownOuts(type);
  if (port) return { tile: { kind: "value", object: shows, port: `outs.${outOf(id, shows, port, outs, "can be shown")}` }, ...SIZES.value };
  if (outs.length === 0 && Object.keys(mainPorts(type)).length === 0) throw wrong(`The tile "${id}": ${shows} has nothing that a tile can show`);
  const { kind, port: own, w, h } = suggest(type, false);
  return { tile: { kind, object: shows, ...(own && { port: own }) }, w, h };
}

function outOf(id: string, object: string, port: string, outs: readonly (readonly [string, unknown])[], what: string): string {
  const name = port.replace(/^outs\./, "");
  const names = outs.map(([name]) => name);
  if (names.includes(name)) return name;
  throw wrong(`The tile "${id}": ${object} has no out "${name}" that ${what}. It has: ${names.join(", ") || "none"}`);
}

const cellsOf = (grid: Readonly<Record<string, Cell>>) => Object.fromEntries(Object.entries(grid).map(([id, cell]) => [id, writeCell(cell)]));
const wrong = (message: string) => new MixionError("invalid_value", message);
