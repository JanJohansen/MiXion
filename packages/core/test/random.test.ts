// Checks the two promises behind the rules with random input:
// - if a link is allowed, every value from the source is valid for the target
// - the order in which compatible definitions arrive does not matter
// The seed is fixed, so a failure can be repeated.

import { expect, test } from "bun:test";
import { checkValue, matchTypes, parsePortType, type TypeDef, TypeRegistry } from "../src";

let seed = 1;
function random(max: number): number {
  seed = (seed * 48271) % 2147483647;
  return seed % max;
}
const pick = <T>(items: readonly T[]): T => items[random(items.length)]!;
const some = <T>(items: readonly T[]): T[] => items.filter(() => random(2) === 0);
const shuffle = <T>(items: T[]): T[] =>
  items.map((item) => [random(1e6), item] as const).sort(([a], [b]) => a - b).map(([, item]) => item);

type Type = { type: string; options?: string[]; fields?: Record<string, Type>; items?: Type; default?: unknown };

function randomType(depth = 2): Type {
  const simple = ["boolean", "integer", "number", "string", "enum", "time", "color", "any"];
  const type = pick(depth > 0 ? [...simple, "struct", "struct", "list", "map"] : simple);
  if (type === "enum") return { type, options: [pick(["a", "b"]), "c", ...some(["d"])] };
  if (type === "list" || type === "map") return { type, items: randomType(depth - 1) };
  if (type !== "struct") return { type };
  const fields = some(["x", "y", "z"]).map((name): [string, Type] => {
    const field = randomType(depth - 1);
    return [name, random(3) === 0 ? { ...field, default: randomValue(field) } : field];
  });
  return { type, fields: Object.fromEntries(fields) };
}

function randomValue(type: Type): unknown {
  const items = () => Array.from({ length: random(3) }, () => randomValue(type.items!));
  switch (type.type) {
    case "boolean":
      return random(2) === 0;
    case "integer":
    case "time":
      return random(100) - 50;
    case "number":
      return (random(100) - 50) / 4;
    case "string":
      return pick(["", "a", "#ff8800", "long text"]);
    case "enum":
      return pick(type.options!);
    case "color":
      return "#ff8800";
    case "list":
      return items();
    case "map":
      return Object.fromEntries(items().map((item, index) => [`key${index}`, item]));
    case "struct": {
      const fields = Object.entries(type.fields!).filter(
        ([, field]) => field.default === undefined || random(2) === 0,
      );
      return {
        ...Object.fromEntries(fields.map(([name, field]) => [name, randomValue(field)])),
        ...(random(4) === 0 && { extra: 1 }),
      };
    }
    default:
      return randomValue(randomType(1));
  }
}

test("if a link is allowed, every value from the source is valid for the target", () => {
  let allowed = 0;
  for (let round = 0; round < 50_000; round++) {
    const [a, b] = [randomType(), randomType()];
    const [from, to] = [parsePortType(a), parsePortType(b)];
    expect(matchTypes(from, from, () => false)).toBeNull();
    if (matchTypes(from, to, () => false)) continue;
    allowed++;
    for (let i = 0; i < 5; i++) {
      const value = randomValue(a);
      const problem = checkValue(to, value);
      if (problem) throw new Error(JSON.stringify({ a, b, value, problem }));
    }
  }
  expect(allowed).toBeGreaterThan(5000);
});

/** Which texts are used depends on who comes first (DESIGN 4.5), but nothing else does. */
const withoutTexts = (type: unknown) => JSON.parse(JSON.stringify(type, (key, value) => (key === "description" ? undefined : value)));

test("compatible definitions give the same types in any order", () => {
  const texts = ["", "Short", "Other", "A longer text"];
  const text = () => {
    const description = pick(texts);
    return description ? { description } : {};
  };
  const version = (name: string, prefix: string, parents: string[]): TypeDef => ({
    name,
    version: 1,
    extends: parents,
    tags: some(["a", "b", "c"]),
    ...text(),
    ins: {
      [`${prefix}Fixed`]: { type: "number", ...text() },
      ...Object.fromEntries(
        some(["1", "2"]).map((n) => [prefix + n, { type: "integer", default: 1, ...text() }] as const),
      ),
      // A child sometimes describes an inherited port in its own words.
      ...(parents.length > 0 && random(2) === 0 && { pFixed: { type: "number", ...text() } }),
    },
    events: Object.fromEntries(some(["E", "F"]).map((n) => [prefix + n, text()])),
    calls: {
      [`${prefix}Call`]: {
        ...text(),
        args: Object.fromEntries(
          some(["x", "y"]).map((n) => [n, { type: "string", default: "", ...text() }] as const),
        ),
      },
    },
  });

  for (let round = 0; round < 2000; round++) {
    const parents = Array.from({ length: 3 }, () => version("P", "p", []));
    const children = Array.from({ length: 3 }, () => version("C", "c", ["P@1"]));
    const register = () => {
      const registry = new TypeRegistry([]);
      const [first, ...rest] = shuffle(parents);
      for (const def of [first!, ...shuffle([...rest, ...children])]) registry.define(def);
      return withoutTexts({ parent: registry.get("P@1"), child: registry.get("C@1") });
    };
    expect(register()).toEqual(register());
  }
});
