// Where the tiles of a dashboard are, also those in panels (DESIGN 14.16). Everything here works on the
// content of a dashboard, so that the page, the dialog and agents place tiles in the same way.

import { isEqual, type Json } from "@mixion/core";
import { type Cell, COLUMNS, freeCell, type Grid, HIGHEST, inOrder, narrowed, place, readGrid, stacked, without, writeCell } from "./grid";
import { type Box, boxBelow, COLUMN, type Content, fitBox, GAP, gridOf, readFree, ROW, type TileContent } from "./tiles";

/** What has the tiles that are in no panel. */
export const PAGE = "";
const NARROW_COLUMNS = COLUMNS / 2;
const STEP = ROW + GAP;
/** So that there is somewhere to put the first tile. */
const EMPTY_ROWS = 2;

type Tiles = Readonly<Record<string, TileContent>>;
const isPanel = (tiles: Tiles, id: string) => Object.hasOwn(tiles, id) && tiles[id]!.kind === "panel";
export const panelsIn = ({ tiles = {} }: Content): string[] => Object.keys(tiles).filter((id) => isPanel(tiles, id));
/** The panel that a tile is in. A panel cannot be in another. */
export function panelOf({ tiles = {} }: Content, id: string): string {
  const { panel = "" } = tiles[id] ?? {};
  return !isPanel(tiles, id) && isPanel(tiles, panel) ? panel : PAGE;
}

const mapped = <A, B>(record: Readonly<Record<string, A>>, change: (value: A, id: string) => B): Record<string, B> =>
  Object.fromEntries(Object.entries(record).map(([id, value]) => [id, change(value, id)]));
const rowsOf = (grid: Grid) => Math.max(EMPTY_ROWS, ...Object.values(grid).map(({ y, h }) => y + h));

interface Layout {
  /** For the page and each panel: its tiles, in cells that begin at its corner. A closed panel has one row. */
  grids: Record<string, Record<string, Cell>>;
  /** How many columns each panel has: as many as it is wide. */
  columns: Record<string, number>;
  /** The free layout of the page. Inside a panel there is always a grid. */
  boxes: Record<string, Box>;
}
export function readLayout(content: Content): Layout {
  const ids = Object.keys(content.tiles ?? {});
  const panels = panelsIn(content);
  const inside = (panel: string) => ids.filter((id) => panelOf(content, id) === panel);
  const saved: Record<string, number[]> = { ...content.grid };
  for (const id of panels) if (saved[id]?.length === 4) saved[id] = [...saved[id].slice(0, 3), 1];
  const page = readGrid(inside(PAGE), saved);
  // One without a place got the usual size.
  for (const id of panels) page[id]!.h = 1;
  const boxes = mapped(readFree(inside(PAGE), content.free ?? {}, page), (box, id) => (panels.includes(id) ? { ...box, h: ROW } : box));
  const widthOf = (id: string) => {
    if (content.look !== "free") return page[id]!.w;
    return Math.min(COLUMNS, Math.max(1, Math.round((boxes[id]!.w + GAP) / COLUMN)));
  };
  const columns = Object.fromEntries(panels.map((id) => [id, widthOf(id)]));
  const inner = panels.map((id) => [id, readGrid(inside(id), saved, columns[id])] as const);
  return { grids: { [PAGE]: page, ...Object.fromEntries(inner) }, columns, boxes };
}

// --- What a page shows ---

export interface View {
  /** In pixels. */
  width: number;
  isNarrow: boolean;
  isOpen: (panel: string) => boolean;
}

const boxIn = ({ x, y, w, h }: Cell, column: number): Box => ({ x: x * column, y: y * STEP, w: w * column - GAP, h: h * STEP - GAP });

/** How far each box is moved down by those above it that have become higher, also through others. */
function pushes(boxes: Readonly<Record<string, Box>>, higher: Readonly<Record<string, number>>): Record<string, number> {
  const moved: Record<string, number> = {};
  const isBelow = (a: Box, b: Box) => a.y >= b.y + b.h && a.x < b.x + b.w && b.x < a.x + a.w;
  for (const id of Object.keys(boxes).sort((a, b) => boxes[a]!.y - boxes[b]!.y)) {
    const above = Object.keys(moved).filter((other) => isBelow(boxes[id]!, boxes[other]!));
    moved[id] = Math.max(0, ...above.map((other) => moved[other]! + (higher[other] ?? 0)));
  }
  return moved;
}

/** The page with its open panels as high as they are then. Whatever is below them keeps the order. */
const opened = (page: Grid, rows: Readonly<Record<string, number>>) =>
  stacked(mapped(page, (cell, id) => ({ ...cell, h: cell.h + (rows[id] ?? 0) })));

/**
 * Where each tile that can be seen is, in pixels, in the order for the keyboard: each panel before what
 * is in it. An open panel is as high as all of it.
 */
export function placesIn(content: Content, { width, isNarrow, isOpen }: View): Record<string, Box> {
  const { grids, columns, boxes } = readLayout(content);
  const isFree = content.look === "free";
  const inner = Object.fromEntries(
    panelsIn(content).filter(isOpen).map((id) => [id, isNarrow ? narrowed(grids[id]!, NARROW_COLUMNS) : grids[id]!]),
  );
  const rows = mapped(inner, rowsOf);
  let page: Record<string, Box>;
  let order: string[];
  if (isFree && !isNarrow) {
    const higher = mapped(rows, (count) => count * STEP);
    const down = pushes(boxes, higher);
    page = mapped(boxes, ({ x, y, w, h }, id) => ({ x, y: y + down[id]!, w, h: h + (higher[id] ?? 0) }));
    order = inOrder(gridOf(boxes));
  } else {
    const base = isFree ? gridOf(boxes) : grids[PAGE]!;
    const wide = mapped(base, (cell, id) => (id in columns ? { ...cell, h: cell.h + (rows[id] ?? 0), w: COLUMNS } : cell));
    const cells = isNarrow ? narrowed(wide, NARROW_COLUMNS) : opened(base, rows);
    page = mapped(cells, (cell) => boxIn(cell, (width + GAP) / (isNarrow ? NARROW_COLUMNS : COLUMNS)));
    order = inOrder(cells);
  }
  const places: Record<string, Box> = {};
  for (const id of order) {
    const at = page[id]!;
    places[id] = at;
    const column = (at.w + GAP) / (isNarrow ? NARROW_COLUMNS : (columns[id] ?? 1));
    for (const other of inOrder(inner[id] ?? {})) {
      const box = boxIn(inner[id]![other]!, column);
      places[other] = { ...box, x: at.x + box.x, y: at.y + STEP + box.y };
    }
  }
  return places;
}

// --- What changes it ---

/** What is saved is always how it is when all panels are closed. */
const cellsIn = (grid: Grid, panels: readonly string[]) => mapped(grid, (cell, id) => writeCell(panels.includes(id) ? { ...cell, h: 1 } : cell));

/** Every tile has a place in what is saved, and nothing else does. */
export function withAllPlaces(content: Content): Content {
  const grids = Object.values(readLayout(content).grids);
  return { ...content, grid: Object.assign({}, ...grids.map((grid) => mapped(grid, writeCell))) };
}

/**
 * A tile was dragged to this box, or got this size, on a page where all panels are open. It belongs to
 * the panel that its middle is in, and the others make room.
 */
export function movedTo(content: Content, width: number, id: string, box: Box, part: "place" | "size"): Content {
  const { grids, columns, boxes } = readLayout(content);
  const panels = panelsIn(content);
  const isOne = panels.includes(id);
  const isFree = content.look === "free";
  const places = placesIn(content, { width, isNarrow: false, isOpen: () => true });
  const from = panelOf(content, id);
  const [middleX, middleY] = [box.x + box.w / 2, box.y + box.h / 2];
  // Its name is not inside it.
  const isInside = ({ x, y, w, h }: Box) => middleX >= x && middleX <= x + w && middleY >= y + ROW && middleY <= y + h;
  const to = part === "size" ? from : isOne ? PAGE : (panels.find((panel) => isInside(places[panel]!)) ?? PAGE);

  const { panel: _, ...tile } = content.tiles![id]!;
  const next: Content = { ...content, tiles: { ...content.tiles, [id]: to === PAGE ? tile : { ...tile, panel: to } } };
  const grid = { ...content.grid };
  const write = (cells: Grid) => Object.assign(grid, cellsIn(cells, panels));
  const cellAt = (column: number, corner: { x: number; y: number }): Cell => ({
    x: Math.round((box.x - corner.x) / column),
    y: Math.round((box.y - corner.y) / STEP),
    w: Math.round((box.w + GAP) / column),
    h: Math.round((box.h + GAP) / STEP),
  });
  if (to !== from) write(without(grids[from]!, id));
  if (to !== PAGE) {
    const at = places[to]!;
    write(place(grids[to]!, id, cellAt((at.w + GAP) / columns[to]!, { x: at.x, y: at.y + STEP }), columns[to]));
    if (!isFree) return withAllPlaces({ ...next, grid });
    const { [id]: _, ...free } = content.free ?? {};
    return { ...next, grid, free };
  }
  const rows = Object.fromEntries(panels.map((panel) => [panel, rowsOf(grids[panel]!)]));
  if (!isFree) {
    const cell = cellAt((width + GAP) / COLUMNS, { x: 0, y: 0 });
    // An open panel can be higher than any tile, and is as high as it was.
    if (isOne) cell.h = 1 + rows[id]!;
    write(place(opened(grids[PAGE]!, rows), id, cell, COLUMNS, isOne ? cell.h : HIGHEST));
    return withAllPlaces({ ...next, grid });
  }
  if (to !== from) grid[id] = writeCell(freeCell(grids[PAGE]!, grids[from]![id]!.w, grids[from]![id]!.h));
  const fitted = fitBox(isOne ? { ...box, h: ROW } : box);
  const y = closedTop({ ...boxes, [id]: fitted }, id, mapped(rows, (count) => count * STEP));
  const { x, w, h } = fitted;
  return { ...next, grid, free: { ...content.free, [id]: [x, y, w, h] } };
}

/** Where a box in a free layout is when all panels are closed, if this is where it is seen while they are open. */
function closedTop(boxes: Readonly<Record<string, Box>>, id: string, higher: Readonly<Record<string, number>>): number {
  const { [id]: own, ...others } = boxes;
  const wanted = own!.y;
  const seenAt = (y: number) => y + pushes({ ...others, [id]: { ...own!, y } }, higher)[id]!;
  const down = pushes(others, higher);
  const tries = Object.entries(others).flatMap(([other, { y, h }]) => [wanted - down[other]! - (higher[other] ?? 0), y + h]);
  const isBetter = (a: number, b: number) => Math.abs(seenAt(a) - wanted) < Math.abs(seenAt(b) - wanted);
  return tries.filter((y) => y >= 0).reduce((best, y) => (isBetter(y, best) ? y : best), wanted);
}

/**
 * The places that a free layout begins with: as the grid looks on this page. Tiles that had a place in
 * it before keep it, and one that would cover them goes below all others.
 */
export function begunFree(content: Content, view: Omit<View, "isOpen">): Record<string, number[]> {
  // An open panel moves what is below it, and what is saved is how it is when they are closed.
  const closed = placesIn(content, { ...view, isOpen: () => false });
  const isNew = (id: string) => content.free?.[id]?.length !== 4;
  const kept = Object.entries(readLayout(content).boxes).filter(([id]) => !isNew(id)).map(([, box]) => box);
  const covers = (a: Box) => kept.some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h);
  const begun: Record<string, Box> = {};
  const covering: string[] = [];
  for (const id of Object.keys(closed).filter(isNew)) {
    const box = fitBox(closed[id]!);
    if (covers(box)) covering.push(id);
    else begun[id] = box;
  }
  for (const id of covering) {
    const lowest = Math.max(...[...kept, ...Object.values(begun)].map(({ y, h }) => y + h + GAP));
    begun[id] = fitBox({ ...closed[id]!, y: lowest });
  }
  return mapped(begun, writeCell);
}

/** The first place with room for a new tile, on the page or in a panel, and in both layouts if there is a free one. */
export function placeNew(content: Content, w: number, h: number, panel = PAGE): { cell: number[]; box?: number[] } {
  const { grids, columns, boxes } = readLayout(content);
  const cell = freeCell(grids[panel] ?? {}, w, h, columns[panel]);
  return { cell: writeCell(cell), ...(content.look === "free" && panel === PAGE && { box: writeCell(boxBelow(boxes, cell)) }) };
}

function added(content: Content, id: string, tile: TileContent, { w, h }: Cell, panel: string): Content {
  const { cell, box } = placeNew(content, w, h, panel);
  const { panel: _, ...own } = tile;
  return {
    ...content,
    tiles: { ...content.tiles, [id]: { ...own, ...(panel !== PAGE && { panel }) } },
    grid: { ...content.grid, [id]: cell },
    ...(box && { free: { ...content.free, [id]: box } }),
  };
}

/** What was in a panel that is removed is put on the page, so that nothing is lost. */
export function removed(content: Content, id: string): Content {
  const { grids } = readLayout(content);
  const inside = grids[id] ?? {};
  const gone = [id, ...Object.keys(inside)];
  const drop = <T>(record: Readonly<Record<string, T>> = {}) => Object.fromEntries(Object.entries(record).filter(([other]) => !gone.includes(other)));
  const left = cellsIn(without(grids[panelOf(content, id)]!, id), panelsIn(content));
  let next: Content = {
    ...content,
    tiles: drop(content.tiles),
    grid: { ...drop(content.grid), ...left },
    ...(content.free && { free: drop(content.free) }),
  };
  for (const other of inOrder(inside)) next = added(next, other, content.tiles![other]!, inside[other]!, PAGE);
  return next;
}

/** Puts a tile into a panel, or on the page, in the first place with room. */
export function putIn(content: Content, id: string, panel: string): Content {
  const from = panelOf(content, id);
  if (from === panel) return content;
  return added(removed(content, id), id, content.tiles![id]!, readLayout(content).grids[from]![id]!, panel);
}

/** Gives a tile another place or size in what it is in. For programs, which do not see a page. */
export function placedAt(content: Content, id: string, at: readonly number[] = [], size: readonly number[] = []): Content {
  const { grids, columns } = readLayout(content);
  const panel = panelOf(content, id);
  const before = grids[panel]![id]!;
  const [x = before.x, y = before.y] = at;
  const [w = before.w, h = before.h] = size;
  const cells = place(grids[panel]!, id, { x, y, w, h }, columns[panel], isPanel(content.tiles!, id) ? 1 : HIGHEST);
  return { ...content, grid: { ...content.grid, ...mapped(cells, writeCell) } };
}

/** What has to be saved to come from one to the other, so that two people can change a dashboard at once. */
export function changesTo(before: Content, after: Content): Record<string, Json> {
  type Part = Record<string, Json>;
  const differences = (was: Part, is: Part, change: (was: Json | undefined, is: Json) => Json): Part => {
    const ids = [...new Set([...Object.keys(was), ...Object.keys(is)])].filter((id) => !isEqual(was[id], is[id]));
    return Object.fromEntries(ids.map((id) => [id, is[id] === undefined ? null : change(was[id], is[id])]));
  };
  const whole = (_: Json | undefined, is: Json) => is;
  const fields = (was: Json | undefined, is: Json) => (was === undefined ? is : differences(was as Part, is as Part, whole));
  const part = (name: "tiles" | "grid" | "free") =>
    differences((before[name] ?? {}) as unknown as Part, (after[name] ?? {}) as unknown as Part, name === "tiles" ? fields : whole);
  const parts = { tiles: part("tiles"), grid: part("grid"), free: part("free") };
  return Object.fromEntries(Object.entries(parts).filter(([, changes]) => Object.keys(changes).length > 0));
}
