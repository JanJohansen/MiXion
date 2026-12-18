// How tiles make room for each other (DESIGN 14.16).

import { expect, test } from "bun:test";
import { COLUMNS, type Cell, freeCell, type Grid, inOrder, narrowed, place, readGrid, without } from "../shared/grid";

const cell = (x: number, y: number, w: number, h: number): Cell => ({ x, y, w, h });
const THREE = { a: cell(0, 0, 6, 2), b: cell(6, 0, 6, 2), c: cell(0, 2, 12, 1) };

/** Nothing may overlap, be outside, or have room above it. */
function problemsOf(grid: Grid, columns = COLUMNS): string[] {
  const covers = (a: Cell, b: Cell) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const all = Object.entries(grid);
  return all.flatMap(([id, own]) => {
    const others = all.filter(([other]) => other !== id).map(([, other]) => other);
    const up = { ...own, y: own.y - 1 };
    return [
      ...(others.some((other) => covers(own, other)) ? [`${id} covers another`] : []),
      ...(own.x < 0 || own.y < 0 || own.x + own.w > columns ? [`${id} is outside`] : []),
      ...(columns === COLUMNS && own.y > 0 && !others.some((other) => covers(up, other)) ? [`${id} floats`] : []),
    ];
  });
}

test("a tile that is moved gets its place, and the others make room", () => {
  expect(place(THREE, "c", cell(0, 0, 12, 1))).toEqual({ c: cell(0, 0, 12, 1), a: cell(0, 1, 6, 2), b: cell(6, 1, 6, 2) });
  expect(place(THREE, "a", cell(6, 0, 6, 2))).toEqual({ a: cell(6, 0, 6, 2), b: cell(6, 2, 6, 2), c: cell(0, 4, 12, 1) });
  expect(place(THREE, "a", cell(0, 0, 6, 3)).c).toEqual(cell(0, 3, 12, 1)); // It became higher.
  expect(place(THREE, "c", cell(0, 40, 12, 1))).toEqual(THREE); // Nothing floats.
  expect(place(THREE, "b", cell(99, -5, 99, 0)).b).toMatchObject({ x: 0, w: 12, h: 1 });
  expect(without(THREE, "a")).toEqual({ b: cell(6, 0, 6, 2), c: cell(0, 2, 12, 1) });
  expect(without({ ...THREE, b: cell(6, 0, 6, 1) }, "a").c).toEqual(cell(0, 1, 12, 1));
});

test("a new tile gets the first free place", () => {
  expect(freeCell({}, 3, 2)).toEqual(cell(0, 0, 3, 2));
  expect(freeCell({ a: cell(0, 0, 6, 2), b: cell(9, 0, 3, 2) }, 3, 2)).toEqual(cell(6, 0, 3, 2));
  expect(freeCell(THREE, 3, 2)).toEqual(cell(0, 3, 3, 2));
  expect(readGrid(["a", "x", "bad"], { a: [0, 0, 6, 2], bad: [1, 2], gone: [0, 0, 1, 1] })).toEqual({
    a: cell(0, 0, 6, 2), x: cell(6, 0, 3, 2), bad: cell(9, 0, 3, 2),
  });
});

test("a narrow page has the same order", () => {
  expect(narrowed(THREE, COLUMNS)).toEqual(THREE);
  expect(narrowed(THREE, 4)).toEqual({ a: cell(0, 0, 4, 2), b: cell(0, 2, 4, 2), c: cell(0, 4, 4, 1) });
  expect(narrowed({ a: cell(0, 0, 2, 1), b: cell(2, 0, 2, 2), c: cell(4, 0, 2, 1) }, 4)).toEqual({
    a: cell(0, 0, 2, 1), b: cell(2, 0, 2, 2), c: cell(0, 2, 4, 1),
  });
});

test("whatever is done, no tile covers another, is outside or floats", () => {
  let seed = 7;
  const random = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
  let grid: Record<string, Cell> = {};
  for (let step = 0; step < 600; step++) {
    const id = `t${random(12)}`;
    if (!grid[id]) grid = place(grid, id, freeCell(grid, 1 + random(6), 1 + random(4)));
    else if (random(8) === 0) grid = without(grid, id);
    else {
      const wanted = cell(random(14) - 1, random(12), 1 + random(8), 1 + random(4));
      const next = place(grid, id, wanted);
      expect(Object.keys(next).sort()).toEqual(Object.keys(grid).sort());
      grid = next;
    }
    expect(problemsOf(grid)).toEqual([]);
    for (const columns of [2, 4, 6]) {
      const narrow = narrowed(grid, columns);
      expect(problemsOf(narrow, columns)).toEqual([]);
      expect(inOrder(narrow)).toEqual(inOrder(grid));
    }
  }
});
