// Where tiles are in a grid (DESIGN 14.16). They make room for each other, and nothing floats with
// empty space above it.

/** Column, row, width and height, in cells. */
export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Grid = Readonly<Record<string, Cell>>;

/** On a page with enough room. A layout is always made for this many. */
export const COLUMNS = 12;
/** A tile cannot have more rows. */
export const HIGHEST = 12;

const overlaps = (a: Cell, b: Cell) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const limit = (value: number, least: number, most: number) => Math.min(most, Math.max(least, Math.round(value) || 0));

/** A cell that fits, whatever was asked for. */
export function fitCell({ x, y, w, h }: Cell, columns = COLUMNS, highest = HIGHEST): Cell {
  const width = limit(w, 1, columns);
  return { x: limit(x, 0, columns - width), y: Math.max(0, Math.round(y) || 0), w: width, h: limit(h, 1, highest) };
}

/** From top to bottom, and from left to right. */
export const inOrder = (grid: Grid): string[] =>
  Object.keys(grid).sort((a, b) => grid[a]!.y - grid[b]!.y || grid[a]!.x - grid[b]!.x || a.localeCompare(b));

/** Moves everything up as far as it can go. */
function settle(grid: Grid, order: readonly string[]): Record<string, Cell> {
  const placed: Record<string, Cell> = {};
  for (const id of order) {
    const cell = { ...grid[id]! };
    const isFree = (y: number) => !Object.values(placed).some((other) => overlaps({ ...cell, y }, other));
    while (!isFree(cell.y)) cell.y++;
    while (cell.y > 0 && isFree(cell.y - 1)) cell.y--;
    placed[id] = cell;
  }
  return placed;
}

/** Puts each tile directly below those that were above it, also when one of them has become higher. */
export function stacked(grid: Grid): Record<string, Cell> {
  const placed: Record<string, Cell> = {};
  for (const id of inOrder(grid)) {
    const cell = grid[id]!;
    const above = Object.values(placed).filter(({ x, w }) => cell.x < x + w && x < cell.x + cell.w);
    placed[id] = { ...cell, y: Math.max(0, ...above.map(({ y, h }) => y + h)) };
  }
  return placed;
}

/** Puts a tile somewhere, or gives it another size. The others make room. */
export function place(grid: Grid, id: string, wanted: Cell, columns = COLUMNS, highest = HIGHEST): Record<string, Cell> {
  const cell = fitCell(wanted, columns, highest);
  const next = { ...grid, [id]: cell };
  // It comes before those that it covers, also where it only covers the lower half of one.
  const covered = Object.keys(grid).filter((other) => other !== id && overlaps(cell, grid[other]!));
  const isBefore = (other: string) => !covered.includes(other) && grid[other]!.y < cell.y;
  const others = inOrder(next).filter((other) => other !== id);
  return settle(next, [...others.filter(isBefore), id, ...others.filter((other) => !isBefore(other))]);
}

export function without(grid: Grid, id: string): Record<string, Cell> {
  const { [id]: _, ...others } = grid;
  return settle(others, inOrder(others));
}

/** The first place from the top where a new tile fits, without moving any other. */
export function freeCell(grid: Grid, w: number, h: number, columns = COLUMNS): Cell {
  const size = fitCell({ x: 0, y: 0, w, h }, columns);
  for (let y = 0; ; y++) {
    for (let x = 0; x + size.w <= columns; x++) {
      const cell = { ...size, x, y };
      if (!Object.values(grid).some((other) => overlaps(cell, other))) return cell;
    }
  }
}

/**
 * The same tiles on a narrower page, in the same order. Those beside each other stay so if they fit,
 * and the last one in a row takes what is left.
 */
export function narrowed(grid: Grid, columns: number): Record<string, Cell> {
  if (columns >= COLUMNS) return { ...grid };
  const placed: Record<string, Cell> = {};
  let [x, y, rowHeight] = [0, 0, 0];
  let last: Cell | undefined;
  const endRow = () => last && (last.w = columns - last.x);
  for (const id of inOrder(grid)) {
    const { h } = grid[id]!;
    const { w } = fitCell(grid[id]!, columns);
    if (x + w > columns) {
      endRow();
      [x, y, rowHeight] = [0, y + rowHeight, 0];
    }
    placed[id] = last = { x, y, w, h };
    x += w;
    rowHeight = Math.max(rowHeight, h);
  }
  endRow();
  return placed;
}

/** What is saved can be damaged, or be without a place for a tile. Each tile gets one. */
export function readGrid(tiles: readonly string[], saved: Readonly<Record<string, readonly number[]>>, columns = COLUMNS): Record<string, Cell> {
  const grid: Record<string, Cell> = {};
  const known = tiles.filter((id) => saved[id]?.length === 4 && saved[id].every(Number.isFinite));
  for (const id of known) {
    const [x, y, w, h] = saved[id]!;
    grid[id] = fitCell({ x: x!, y: y!, w: w!, h: h! }, columns);
  }
  const settled = settle(grid, inOrder(grid));
  for (const id of tiles) settled[id] ??= freeCell(settled, 3, 2, columns);
  return settled;
}
export const writeCell = ({ x, y, w, h }: Cell): number[] => [x, y, w, h];
