// Panels: where the tiles in and below them are, and what moves them (DESIGN 14.16).

import { expect, test } from "bun:test";
import { TypeRegistry } from "@mixion/core";
import { arrange } from "../shared/arrange";
import { begunFree, changesTo, movedTo, panelOf, placedAt, placeNew, placesIn, putIn, readLayout, removed, type View } from "../shared/layout";
import { type Box, type Content, GAP, ROW } from "../shared/tiles";

const STEP = ROW + GAP;
/** Each column is 100 wide. */
const WIDTH = 1200 - GAP;
const open: View = { width: WIDTH, isNarrow: false, isOpen: () => true };
const closed: View = { ...open, isOpen: () => false };
const lamp = (panel?: string) => ({ kind: "object", object: "a/lamp", ...(panel && { panel }) });

/** A panel with two lamps, one below it, and one beside it. */
const KITCHEN: Content = {
  tiles: { lamps: { kind: "panel", name: "Lamps" }, a: lamp("lamps"), b: lamp("lamps"), below: lamp(), beside: lamp() },
  grid: { lamps: [0, 0, 6, 1], a: [0, 0, 3, 2], b: [3, 0, 3, 3], below: [0, 1, 6, 2], beside: [6, 0, 3, 2] },
};
const cellOf = ({ x, y, w, h }: Box) => [x / 100, y / STEP, (w + GAP) / 100, (h + GAP) / STEP].map((value) => Math.round(value * 100) / 100);
const cells = (content: Content, view = open) => Object.fromEntries(Object.entries(placesIn(content, view)).map(([id, box]) => [id, cellOf(box)]));
const drag = (content: Content, id: string, column: number, row: number) =>
  movedTo(content, WIDTH, id, { ...placesIn(content, open)[id]!, x: column * 100, y: row * STEP }, "place");

test("a closed panel hides its tiles, and an open one moves those below it", () => {
  expect(cells(KITCHEN, closed)).toEqual({ lamps: [0, 0, 6, 1], below: [0, 1, 6, 2], beside: [6, 0, 3, 2] });
  expect(cells(KITCHEN)).toEqual({ lamps: [0, 0, 6, 4], a: [0, 1, 3, 2], b: [3, 1, 3, 3], below: [0, 4, 6, 2], beside: [6, 0, 3, 2] });
  // For the keyboard, what is in it comes after it.
  expect(Object.keys(placesIn(KITCHEN, open))).toEqual(["lamps", "a", "b", "beside", "below"]);
});

test("tiles keep their order when a panel opens, also where there is room above them", () => {
  const wide: Content = {
    tiles: { p: { kind: "panel" }, x: lamp("p"), t: lamp(), u: lamp() },
    grid: { p: [0, 0, 6, 1], x: [0, 0, 3, 4], t: [0, 1, 9, 2], u: [8, 3, 3, 2] },
  };
  expect(cells(wide)).toMatchObject({ t: [0, 5, 9, 2], u: [8, 7, 3, 2] });
  expect(cells(wide, closed)).toMatchObject({ t: [0, 1, 9, 2], u: [8, 3, 3, 2] });
});

test("a tile is dragged into a panel and out again", () => {
  const inside = drag(KITCHEN, "beside", 0, 1);
  expect(panelOf(inside, "beside")).toBe("lamps");
  expect(inside.grid!.beside).toEqual([0, 0, 3, 2]);
  expect(cells(inside)).toMatchObject({ beside: [0, 1, 3, 2], a: [0, 3, 3, 2], lamps: [0, 0, 6, 5] });
  const outside = drag(inside, "beside", 8, 0);
  expect(outside.tiles!.beside).toEqual(lamp());
  expect(cells(outside)).toEqual({ ...cells(KITCHEN), beside: [8, 0, 3, 2] });
  // On its name is above it, and what is in it follows.
  expect(cells(drag(KITCHEN, "below", 0, -1))).toMatchObject({ below: [0, 0, 6, 2], lamps: [0, 2, 6, 4], a: [0, 3, 3, 2] });
});

test("a panel is moved and made narrower with what is in it, and cannot be in another", () => {
  const moved = drag(KITCHEN, "lamps", 6, 0);
  expect(cells(moved)).toMatchObject({ lamps: [6, 0, 6, 4], a: [6, 1, 3, 2], beside: [6, 4, 3, 2], below: [0, 0, 6, 2] });
  expect(moved.grid!.lamps).toEqual([6, 0, 6, 1]);
  const box = placesIn(KITCHEN, open).lamps!;
  const narrow = movedTo(KITCHEN, WIDTH, "lamps", { ...box, w: 300 - GAP, h: 900 }, "size");
  expect(cells(narrow)).toMatchObject({ lamps: [0, 0, 3, 6], a: [0, 1, 3, 2], b: [0, 3, 3, 3] });
  const two: Content = { tiles: { p: { kind: "panel" }, q: { kind: "panel", panel: "p" } }, grid: { p: [0, 0, 6, 1], q: [6, 0, 3, 1] } };
  expect(panelOf(drag(two, "q", 0, 1), "q")).toBe("");
  // One that is higher than any tile can be.
  const high: Content = { tiles: { p: { kind: "panel" }, a: lamp("p"), b: lamp("p") }, grid: { p: [0, 0, 6, 1], a: [0, 0, 3, 12], b: [0, 12, 3, 12] } };
  expect(cells(drag(high, "p", 2, 0)).p).toEqual([2, 0, 6, 25]);
});

test("in a free layout, only what is below an open panel moves, and it is saved as when it is closed", () => {
  const free: Content = {
    ...KITCHEN,
    look: "free",
    tiles: { ...KITCHEN.tiles, next: lamp() },
    free: { lamps: [0, 100, 540, 999], below: [0, 180, 300, 100], next: [200, 300, 500, 100], beside: [600, 180, 300, 100] },
  };
  expect(placesIn(free, closed)).toEqual({
    lamps: { x: 0, y: 100, w: 540, h: ROW },
    below: { x: 0, y: 180, w: 300, h: 100 },
    beside: { x: 600, y: 180, w: 300, h: 100 },
    next: { x: 200, y: 300, w: 500, h: 100 },
  });
  const seen = placesIn(free, open);
  const more = 3 * STEP;
  expect([seen.lamps!.h, seen.below!.y, seen.next!.y, seen.beside!.y]).toEqual([ROW + more, 180 + more, 300 + more, 180]);
  expect(seen.b).toMatchObject({ x: 276, y: 100 + STEP, w: 264 });

  const to = (id: string, x: number, y: number) => movedTo(free, WIDTH, id, { ...seen[id]!, x, y }, "place");
  for (const [id, x, y] of [["below", 40, 600], ["beside", 100, 700], ["below", 700, 40], ["lamps", 40, 20]] as const) {
    expect(placesIn(to(id, x, y), open)[id]).toMatchObject({ x, y });
  }
  expect(to("below", 40, 600).free!.below).toEqual([40, 600 - more, 300, 100]);
  expect(to("lamps", 40, 20).free!.lamps).toEqual([40, 20, 540, ROW]);
  const inside = to("beside", 0, 100 + STEP);
  expect([panelOf(inside, "beside"), inside.free!.beside]).toEqual(["lamps", undefined]);
  const back = movedTo(inside, WIDTH, "beside", { x: 800, y: 40, w: 300, h: 100 }, "place");
  expect([panelOf(back, "beside"), back.free!.beside, back.grid!.beside!.length]).toEqual(["", [800, 40, 300, 100], 4]);
});

test("a narrow page has the same panels, as wide as the page", () => {
  const phone = { ...open, width: 600 - GAP, isNarrow: true };
  expect(cells(KITCHEN, phone)).toEqual({ lamps: [0, 0, 6, 4], a: [0, 1, 3, 2], b: [3, 1, 3, 3], beside: [0, 4, 6, 2], below: [0, 6, 6, 2] });
  expect(cells(KITCHEN, { ...phone, isOpen: () => false })).toEqual({ lamps: [0, 0, 6, 1], beside: [0, 1, 6, 2], below: [0, 3, 6, 2] });
});

test("tiles get a place in a panel without a page, and come back when it is removed", () => {
  expect(placeNew(KITCHEN, 3, 2, "lamps")).toEqual({ cell: [0, 2, 3, 2] });
  const inside = putIn(KITCHEN, "below", "lamps");
  expect([inside.tiles!.below!.panel, inside.grid!.below]).toEqual(["lamps", [0, 3, 6, 2]]);
  expect(putIn(inside, "below", "").tiles!.below).toEqual(lamp());
  const gone = removed(KITCHEN, "lamps");
  expect(gone.tiles).toEqual({ a: lamp(), b: lamp(), below: lamp(), beside: lamp() });
  expect(Object.keys(readLayout(gone).grids[""]!).length).toBe(4);
  expect(Object.keys(removed({ ...KITCHEN, look: "free", free: {} }, "lamps").free!).sort()).toEqual(["a", "b"]);
  // One that has been removed by another page meanwhile.
  expect(panelOf({ tiles: { a: lamp("gone") } }, "a")).toBe("");
});

test("only what is different is saved, as it is when the panels are closed", () => {
  expect(changesTo(KITCHEN, KITCHEN)).toEqual({});
  expect(changesTo(KITCHEN, drag(KITCHEN, "below", 0, 4))).toEqual({}); // Where it was.
  expect(changesTo(KITCHEN, drag(KITCHEN, "beside", 7, 0))).toEqual({ grid: { beside: [7, 0, 3, 2] } });
  const out = changesTo(KITCHEN, removed(KITCHEN, "lamps"));
  expect(out.tiles).toEqual({ lamps: null, a: { panel: null }, b: { panel: null } });
  expect((out.grid as Record<string, unknown>).lamps).toBe(null);
});

test("an agent changes what is in a panel, and leaves it there", () => {
  const registry = new TypeRegistry();
  const typeOf = () => registry.get("Lamp@1")!;
  const next = arrange(KITCHEN, { a: { name: "Table", at: [3, 0] }, c: { object: "a/lamp" } }, ["below"], typeOf);
  expect(next.tiles).toEqual({ lamps: KITCHEN.tiles!.lamps!, a: { ...lamp("lamps"), name: "Table" }, b: lamp("lamps"), beside: lamp(), c: lamp() });
  expect(next.grid).toMatchObject({ a: [3, 0, 3, 2], b: [3, 2, 3, 3], c: [9, 0, 3, 2] });
  expect(placedAt(KITCHEN, "lamps", [0, 0], [12, 9]).grid!.lamps).toEqual([0, 0, 12, 1]);
  expect(arrange(KITCHEN, {}, ["lamps"], typeOf).tiles!.a).toEqual(lamp());
});

test("whatever is done, nothing that can be seen covers another tile", () => {
  let seed = 11;
  const random = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
  const covers = (a: Box, b: Box) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
  let content: Content = { tiles: { p: { kind: "panel" }, q: { kind: "panel" } } };
  for (let i = 0; i < 9; i++) content = { ...content, tiles: { ...content.tiles, [`t${i}`]: lamp() } };
  const ids = Object.keys(content.tiles!);
  const views = [open, closed, { ...open, isOpen: (panel: string) => panel === "p" }, { ...open, width: 600 - GAP, isNarrow: true }];
  let inPanels = 0;
  for (let step = 0; step < 400; step++) {
    const id = ids[random(ids.length)]!;
    const box = placesIn(content, open)[id]!;
    const isSize = random(4) === 0;
    const size = { w: (1 + random(8)) * 100 - GAP, h: (1 + random(4)) * STEP - GAP };
    content = movedTo(content, WIDTH, id, isSize ? { ...box, ...size } : { ...box, x: random(11) * 100, y: random(14) * STEP }, isSize ? "size" : "place");
    for (const view of views) {
      const places = placesIn(content, view);
      const seen = Object.entries(places);
      const isBeside = (a: string, b: string) => a !== b && panelOf(content, a) === panelOf(content, b);
      expect(seen.filter(([a, box]) => seen.some(([b, other]) => isBeside(a, b) && covers(box, other)))).toEqual([]);
      for (const [id, { x, y, w, h }] of seen) {
        expect(x >= 0 && x + w <= view.width + 1).toBe(true);
        const around = places[panelOf(content, id)];
        if (around) expect(y >= around.y + ROW && y + h <= around.y + around.h + 1 && x >= around.x && x + w <= around.x + around.w + 1).toBe(true);
      }
    }
    inPanels += ids.filter((id) => panelOf(content, id)).length;
  }
  expect(inPanels).toBeGreaterThan(200); // Or it would not have tried much.
});

test("a free layout begins as the grid, and what is new in it covers nothing", () => {
  const first = begunFree(KITCHEN, open);
  expect(first).toEqual({ lamps: [0, 0, 588, ROW], below: [0, STEP, 588, 2 * STEP - GAP], beside: [600, 0, 288, 2 * STEP - GAP] });
  expect(begunFree({ ...KITCHEN, free: first }, open)).toEqual({});
  // The panel is new, and there is something where the grid has it.
  const { lamps: _, ...others } = first;
  expect(begunFree({ ...KITCHEN, free: { ...others, below: [0, 20, 588, 140] } }, open)).toEqual({ lamps: [0, 172, 588, ROW] });
  expect(begunFree({ ...KITCHEN, free: others }, open)).toEqual({ lamps: first.lamps! });
});
