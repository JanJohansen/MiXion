import { expect, test } from "bun:test";
import { valueWidth } from "../shared/text-width";

test("a longer value is wider, and so is one with a unit", () => {
  expect(valueWidth("21.4")).toBeGreaterThan(valueWidth("43"));
  expect(valueWidth("21.4", "°C")).toBeGreaterThan(valueWidth("21.4"));
  expect(valueWidth("21.4", "°C")).toBeLessThan(valueWidth("21.4°C"));
});

test("all digits are equally wide, so that a value keeps its size when it changes", () => {
  expect(valueWidth("11.1")).toBe(valueWidth("88.8"));
});

test("a value that is empty has a width, since something is divided by it", () => {
  expect(valueWidth("")).toBeGreaterThan(0);
});
