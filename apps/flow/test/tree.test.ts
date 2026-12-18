import { expect, test } from "bun:test";
import { cleanFolder, foldersOf, moveFolder, rowsOf, type TreeFlow } from "../web/tree";

const flows: TreeFlow[] = [
  { id: "f/1", name: "Trying", folder: "" },
  { id: "f/2", name: "Hall 10", folder: "Light/Hall" },
  { id: "f/3", name: "Hall 9", folder: "Light/Hall/" },
  { id: "f/4", name: "Evening", folder: " Light " },
  { id: "f/5", name: "Prices", folder: "Energy" },
  { id: "f/6", name: "Lighthouse", folder: "Lighthouse" },
];
const text = (closed: string[] = []) =>
  rowsOf(flows, new Set(closed)).map((row) => "  ".repeat(row.depth) + (row.kind === "folder" ? `${row.name}/ ${row.count}` : row.name));

test("folders come first, and everything is in order", () => {
  expect(text()).toEqual(["Energy/ 1", "  Prices", "Light/ 3", "  Hall/ 2", "    Hall 9", "    Hall 10", "  Evening", "Lighthouse/ 1", "  Lighthouse", "Trying"]);
});

test("what is in a closed folder is left out, but still counted", () => {
  expect(text(["Light", "Energy"])).toEqual(["Energy/ 1", "Light/ 3", "Lighthouse/ 1", "  Lighthouse", "Trying"]);
  expect(text(["Light/Hall"])).toContain("  Hall/ 2");
});

test("a folder is there when only other folders are in it", () => {
  expect(foldersOf([{ folder: "A/B/C" }, { folder: "" }, { folder: "A/D" }])).toEqual(["A", "A/B", "A/B/C", "A/D"]);
  expect(cleanFolder(" / Light //Hall / ")).toBe("Light/Hall");
});

test("a folder takes everything in it along, and cannot be moved into itself", () => {
  expect(moveFolder(flows, "Light", "House/Lamps")).toEqual([
    { id: "f/2", folder: "House/Lamps/Hall" },
    { id: "f/3", folder: "House/Lamps/Hall" },
    { id: "f/4", folder: "House/Lamps" },
  ]);
  expect(moveFolder(flows, "Light/Hall", "Hall").map(({ folder }) => folder)).toEqual(["Hall", "Hall"]);
  expect(moveFolder(flows, "Light", "Light/Hall")).toEqual([]);
  expect(moveFolder(flows, "Light", "Light")).toEqual([]);
});
