import { expect, test } from "bun:test";
import updates from "@mixion/protocol-tests/updates.json" with { type: "text" };
import { applyPatch, checkPatched, diff, type Json, parsePortType, updateFor } from "../src";

// Parsed here, because importing it as JSON would lose the key "__proto__".
const cases: { name: string; before: Json; after: Json; patch: Json }[] = JSON.parse(
  updates as unknown as string,
);

test.each(cases.map((item) => [item.name, item] as const))("%s", (_, { before, after, patch }) => {
  const original = JSON.stringify(before);
  expect(JSON.stringify(diff(before, after))).toBe(JSON.stringify(patch));
  const result = applyPatch(before, patch);
  expect(Object.entries(result!)).toEqual(Object.entries(after!));
  expect(diff(result, after)).toBeUndefined();
  expect(JSON.stringify(before)).toBe(original); // values are never modified
});

test("the whole value is sent if it is smaller than the change", () => {
  const before = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`k${i}`, i]));
  expect(updateFor(before, { a: 1 })).toEqual({ value: { a: 1 } });
  expect(updateFor(before, { ...before, k1: 5 })).toEqual({ patch: { k1: 5 } });
  expect(updateFor({ a: 1 }, { a: 1 })).toBeUndefined();
  expect(updateFor({ a: 1 }, null)).toEqual({ value: null });
});

test("only the changed part of a value is checked", () => {
  const entry = { type: "struct", fields: { title: "string", n: { type: "integer", default: 0 } } };
  const type = parsePortType({ type: "map", items: entry });
  const before = { a: { title: "A", n: 1 } };
  const check = (patch: Json) => checkPatched(type, before, applyPatch(before, patch), patch)?.path ?? null;
  expect(check({ a: { title: "B" } })).toBeNull();
  expect(check({ a: { n: null } })).toBeNull();
  expect(check({ a: null })).toBeNull();
  expect(check({ b: { title: "B" } })).toBeNull();
  expect(check({ a: { title: null } })).toBe("a.title");
  expect(check({ a: { n: "1" } })).toBe("a.n");
  expect(check({ b: { n: 1 } })).toBe("b.title");
  expect(check({ a: 5 })).toBe("a");
});
