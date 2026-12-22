// Runs the shared JSON cases. Their format is described in packages/protocol-tests/README.md.

import { describe, expect, test } from "bun:test";
import definitions from "@mixion/protocol-tests/types/definitions.json";
import links from "@mixion/protocol-tests/types/links.json";
import matching from "@mixion/protocol-tests/types/matching.json";
import values from "@mixion/protocol-tests/types/values.json";
import {
  checkValue,
  LinkTypes,
  matchTypes,
  MixionError,
  parsePortType,
  type PortRef,
  type TypeDef,
  TypeRegistry,
} from "../src";

function registryWith(types: unknown[] = []): TypeRegistry {
  const registry = new TypeRegistry([]);
  for (const type of types) registry.define(type as TypeDef);
  return registry;
}

function permutations<T>(items: T[]): T[][] {
  if (items.length < 2) return [items];
  return items.flatMap((item, index) =>
    permutations(items.toSpliced(index, 1)).map((rest) => [item, ...rest]),
  );
}

/** Keeps only the keys that `expected` mentions, and turns absent ones into null. */
function pick(actual: unknown, expected: unknown): unknown {
  if (expected === null) return actual ?? null;
  if (typeof expected !== "object" || Array.isArray(expected)) return actual;
  if (typeof actual !== "object" || actual === null) return actual;
  return Object.fromEntries(
    Object.entries(expected).map(([key, value]) => [
      key,
      pick((actual as Record<string, unknown>)[key], value),
    ]),
  );
}

describe("definitions", () => {
  interface Case {
    name: string;
    types?: unknown[];
    anyOrder?: boolean;
    steps: {
      define: unknown;
      texts?: "keep" | "replace";
      status?: string;
      warnings?: string[];
      error?: string;
      paths?: string[];
    }[];
    result?: Record<string, unknown>;
  }

  test.each((definitions as Case[]).map((item) => [item.name, item] as const))("%s", (_, item) => {
    const results = (item.anyOrder ? permutations(item.steps) : [item.steps]).map((steps) => {
      const registry = registryWith(item.types);
      for (const { define, texts, status, warnings, error, paths } of steps) {
        if (!error) {
          const result = registry.define(define as TypeDef, texts);
          if (status) expect(result.status).toBe(status as typeof result.status);
          if (warnings) {
            expect(result.warnings.map(({ path }) => path).sort()).toEqual([...warnings].sort());
          }
          continue;
        }
        const before = structuredClone(registry.list());
        let thrown: unknown;
        try {
          registry.define(define as TypeDef);
        } catch (caught) {
          thrown = caught;
        }
        expect(thrown).toBeInstanceOf(MixionError);
        const { code, problems } = thrown as MixionError;
        expect(code).toBe(error as typeof code);
        if (paths) expect(problems.map(({ path }) => path).sort()).toEqual([...paths].sort());
        expect(registry.list()).toEqual(before);
      }
      for (const [id, expected] of Object.entries(item.result ?? {})) {
        expect(pick(registry.get(id), expected)).toEqual(expected);
      }
      return Object.fromEntries(registry.list().map((type) => [type.id, type]));
    });
    for (const result of results) expect(result).toEqual(results[0]!);
  });
});

describe("values", () => {
  test.each(values.map((item) => [item.name, item] as const))("%s", (_, item) => {
    const type = parsePortType(item.type);
    for (const value of item.valid) expect([value, checkValue(type, value)]).toEqual([value, null]);
    for (const value of item.invalid) {
      expect([value, checkValue(type, value)]).not.toEqual([value, null]);
    }
  });
});

describe("matching", () => {
  test.each(matching.map((item) => [item.name, item] as const))("%s", (_, item) => {
    const { isA } = registryWith(item.types);
    const problem = matchTypes(parsePortType(item.from), parsePortType(item.to), isA);
    if (item.ok) expect(problem).toBeNull();
    else expect(problem?.message).toBeString();
  });
});

describe("links", () => {
  interface Step {
    link?: string;
    from?: string;
    to?: string;
    ok?: boolean;
    unlink?: string;
    expect?: Record<string, unknown>;
  }
  const registry = registryWith(links.types);
  const objects: Record<string, string> = links.objects;

  const refTo = (text: string): PortRef => {
    const [object = "", port = ""] = text.split("#");
    return { object, port, type: registry.get(objects[object]!)! };
  };

  test.each(links.cases.map((item) => [item.name, item.steps as Step[]] as const))(
    "%s",
    (_, steps) => {
      const linkTypes = new LinkTypes(registry.isA);
      for (const step of steps) {
        if (step.link) {
          const problem = linkTypes.link(step.link, refTo(step.from!), refTo(step.to!));
          expect([step.link, problem === null]).toEqual([step.link, step.ok!]);
        }
        if (step.unlink) linkTypes.unlink(step.unlink);
        for (const [port, expected] of Object.entries(step.expect ?? {})) {
          const { label, description, multi, ...type } = linkTypes.typeOf(refTo(port)) as Record<
            string,
            unknown
          >;
          expect([port, type]).toEqual([port, { ...parsePortType(expected) }]);
        }
      }
    },
  );
});
