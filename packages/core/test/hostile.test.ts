// Definitions and values come from other machines, so strange ones must be refused, not crash.

import { expect, test } from "bun:test";
import { checkValue, MixionError, parsePortType, type TypeDef, TypeRegistry } from "../src";

function nested(depth: number, wrap: (inner: unknown) => unknown, inner: unknown): unknown {
  for (let i = 0; i < depth; i++) inner = wrap(inner);
  return inner;
}

test("names that every JavaScript object has are ordinary port names", () => {
  const registry = new TypeRegistry([]);
  const names = { constructor: "boolean", toString: "boolean", valueOf: "boolean" } as const;
  registry.define({ name: "A", version: 1, ins: { x: "boolean" } });
  registry.define({ name: "B", version: 1, extends: "A@1", ins: names, outs: names });
  expect(Object.keys(registry.get("B@1")!.ins)).toEqual(["x", "constructor", "toString", "valueOf"]);

  const struct = parsePortType({ type: "struct", fields: { constructor: "string" } });
  expect(checkValue(struct, {})?.path).toBe("constructor");
});

test("a __proto__ key is refused as a name, and harmless in a map", () => {
  const def = JSON.parse('{"name":"A","version":1,"ins":{"__proto__":"boolean"}}');
  expect(() => new TypeRegistry([]).define(def)).toThrow(MixionError);
  const map = parsePortType({ type: "map", items: "integer" });
  expect(checkValue(map, JSON.parse('{"__proto__":1}'))).toBeNull();
  expect(checkValue(map, JSON.parse('{"__proto__":"x"}'))?.path).toBe("__proto__");
});

test("deep nesting is refused without a stack overflow", () => {
  const type = nested(100_000, (items) => ({ type: "list", items }), "any");
  expect(() => parsePortType(type)).toThrow(MixionError);
  const value = nested(100_000, (inner) => [inner], 1);
  expect(checkValue({ type: "any" }, value)?.message).toContain("nested");
});

test("a definition that is not an object is refused", () => {
  for (const input of [null, undefined, 1, "A", []]) {
    expect(() => new TypeRegistry([]).define(input as unknown as TypeDef)).toThrow(MixionError);
  }
});

test("values that JSON cannot carry are refused", () => {
  const values = [undefined, Number.NaN, Infinity, 1n, () => 1, new Date(), new Map(), [undefined]];
  for (const value of values) expect(checkValue({ type: "any" }, value)).not.toBeNull();
  expect(checkValue({ type: "number" }, Number.NaN)).not.toBeNull();
  expect(checkValue({ type: "map", items: { type: "any" } }, new Date())).not.toBeNull();
});

test("changing a definition after it was registered has no effect", () => {
  const registry = new TypeRegistry([]);
  const list = { type: "list", items: "integer", default: [1] } as const;
  const def = { name: "A", version: 1, tags: ["a"], ins: { list: structuredClone(list) } };
  registry.define(def as unknown as TypeDef);
  (def.ins.list.default as unknown as number[]).push(2);
  def.tags.push("b");
  expect(registry.get("A@1")).toMatchObject({ tags: ["a"], ins: { list: { default: [1] } } });
});
