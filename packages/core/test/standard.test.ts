import { expect, test } from "bun:test";
import { MixionError, STANDARD_TYPES, type TypeDef, TypeRegistry } from "../src";

const lamp = STANDARD_TYPES.find((type) => type.name === "Lamp")!;

function codeOf(registry: TypeRegistry, def: unknown): string | undefined {
  try {
    registry.define(def as TypeDef);
    return undefined;
  } catch (error) {
    if (error instanceof MixionError) return error.code;
    throw error;
  }
}

test("the standard types are registered from the start", () => {
  const registry = new TypeRegistry();
  expect(registry.list()).toHaveLength(STANDARD_TYPES.length);
  expect(registry.get("Lamp@1")?.lineage).toEqual(["Lamp@1", "Switchable@1"]);
  expect(registry.isA("Lamp@1", "Switchable@1")).toBeTrue();
  expect(registry.isA("Switchable@1", "Lamp@1")).toBeFalse();
});

test("a client can register a standard type as it is, or an older version of it", () => {
  const registry = new TypeRegistry();
  const { calls: _, ...older } = lamp;
  expect(registry.define(lamp).status).toBe("unchanged");
  expect(registry.define(older).status).toBe("unchanged");
  // Its texts are those of the hub, and an older client cannot do anything about that.
  for (const description of ["Lit", "A much longer description than the one that the hub has for this type today"]) {
    expect(registry.define({ ...lamp, description }, "replace")).toMatchObject({ status: "unchanged", warnings: [] });
  }
  expect(registry.get("Lamp@1")!.description).toBe(lamp.description!);
});

test("standard names are reserved", () => {
  const registry = new TypeRegistry();
  expect(codeOf(registry, { ...lamp, events: { exploded: {} } })).toBe("type_conflict");
  expect(codeOf(registry, { name: "Lamp", version: 2 })).toBe("type_conflict");
  expect(codeOf(registry, { name: "acme.Lamp", version: 2, extends: "Lamp@1" })).toBeUndefined();
});

test("define reports every type that is now different", () => {
  const registry = new TypeRegistry([]);
  registry.define({ name: "A", version: 1 });
  registry.define({ name: "B", version: 1, extends: "A@1" });
  registry.define({ name: "C", version: 1 });
  const addition: TypeDef = { name: "A", version: 1, events: { x: {} } };
  expect(registry.define(addition).changed).toEqual(["A@1", "B@1"]);
  expect(registry.define(addition).changed).toEqual([]);
});
