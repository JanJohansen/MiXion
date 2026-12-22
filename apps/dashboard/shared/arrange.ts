// Changes a dashboard by what its tiles should show, for programs such as agents (DESIGN 14.16). How
// each tile looks and where it is are worked out here.

import { MixionError, type ResolvedType } from "@mixion/core";
import { panelOf, placedAt, placeNew, removed, withAllPlaces } from "./layout";
import { canShow, type Content, newPort, numberOuts, shownOuts, SIZES, suggest, type TileContent } from "./tiles";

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
  let next = withAllPlaces({ ...content, tiles: content.tiles ?? {} });
  for (const id of remove) {
    if (!Object.hasOwn(next.tiles!, id)) throw wrong(`There is no tile "${id}" to remove`);
    next = removed(next, id);
  }
  for (const [id, wish] of Object.entries(wishes)) {
    if (!ID.test(id)) throw wrong(`The id "${id}" must be letters, digits, _ and -`);
    const tiles = next.tiles!;
    const before = Object.hasOwn(tiles, id) ? tiles[id] : undefined;
    const shown = newLook(id, wish, before, tiles, typeOf);
    if (!shown && !before) throw wrong(`The tile "${id}" must have an object, a graph, a button or a text`);
    if (!before) {
      const { cell, box } = placeNew(next, shown!.w, shown!.h);
      next = { ...next, grid: { ...next.grid, [id]: cell }, ...(box && { free: { ...next.free, [id]: box } }) };
    }
    const name = wish.name?.trim() || before?.name;
    // What is in a panel stays there.
    const panel = before && panelOf(next, id);
    const tile = { ...(shown?.tile ?? before!), ...(name && { name }), ...(panel && { panel }) };
    next = { ...next, tiles: { ...tiles, [id]: tile } };
    if (!wish.at?.length && !wish.size?.length) continue;
    if (content.look === "free") throw wrong("The tiles of this dashboard are placed freely, so only people can move them. Leave out the place and the size");
    next = placedAt(next, id, wish.at, wish.size);
  }
  return withAllPlaces(next);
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
  if (port) return { tile: { kind: "value", object: shows, port: `outs.${outOf(id, shows, port, shownOuts(type), "can be shown")}` }, ...SIZES.value };
  if (!canShow(type)) throw wrong(`The tile "${id}": ${shows} has nothing that a tile can show`);
  const { kind, port: own, w, h } = suggest(type, false);
  return { tile: { kind, object: shows, ...(own && { port: own }) }, w, h };
}

function outOf(id: string, object: string, port: string, outs: readonly (readonly [string, unknown])[], what: string): string {
  const name = port.replace(/^outs\./, "");
  const names = outs.map(([name]) => name);
  if (names.includes(name)) return name;
  throw wrong(`The tile "${id}": ${object} has no output "${name}" that ${what}. It has: ${names.join(", ") || "none"}`);
}

const wrong = (message: string) => new MixionError("invalid_value", message);
