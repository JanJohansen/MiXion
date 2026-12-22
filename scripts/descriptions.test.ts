// Every type, port, argument, value of an event and result of our own has a description, which
// people read in the flow editor and the Explorer, and models use to choose the right tool (DESIGN 4.1).

import { expect, test } from "bun:test";
import { join } from "node:path";
import { PORT_KINDS, STANDARD_TYPES, type TypeDef, TypeRegistry } from "../packages/core/src";

const ROOT = join(import.meta.dir, "..");
/** Where the types of plugins are. Those that are made while a plugin runs are not here. */
const FILES = ["connectors/*/types.ts", "node-types/*/index.ts", "templates/plugin/node-types/index.ts", "packages/host/src/host.ts"];

/** Finds type definitions in what a file exports: one, a list of them, or node types. */
function typesIn(exported: unknown): TypeDef[] {
  if (Array.isArray(exported)) return exported.flatMap(typesIn);
  if (typeof exported !== "object" || exported === null) return [];
  if ("type" in exported && "run" in exported) return typesIn(exported.type);
  return "name" in exported && "version" in exported ? [exported as TypeDef] : [];
}

/** Everything in a type that lacks a description, such as "Lamp@1 calls.toggle.result.on". */
function lacking(registry: TypeRegistry, id: string): string[] {
  const type = registry.get(id)!;
  const own = registry.definition(id)!;
  const found: string[] = type.description ? [] : [id];
  for (const kind of PORT_KINDS) {
    for (const name of Object.keys(own[kind])) {
      const port = type[kind][name]!; // with what it inherits
      const at = `${id} ${kind}.${name}`;
      if (!port.description) found.push(at);
      for (const key of ["data", "args", "result"] as const) {
        const fields = (port as unknown as Record<string, Record<string, { description?: string }>>)[key] ?? {};
        for (const [field, { description }] of Object.entries(fields)) if (!description) found.push(`${at}.${key}.${field}`);
      }
    }
  }
  return found;
}

test("the standard types have descriptions", () => {
  const registry = new TypeRegistry();
  expect(STANDARD_TYPES.flatMap(({ name, version }) => lacking(registry, `${name}@${version}`))).toEqual([]);
});

test("the types of our own plugins have descriptions", async () => {
  const registry = new TypeRegistry();
  const files = FILES.flatMap((pattern) => [...new Bun.Glob(pattern).scanSync({ cwd: ROOT })]).sort();
  const types: string[] = [];
  for (const file of files) {
    for (const type of Object.values(await import(join(ROOT, file))).flatMap(typesIn)) types.push(registry.define(type).type.id);
  }
  expect(types.length).toBeGreaterThan(25);
  expect(types.flatMap((id) => lacking(registry, id))).toEqual([]);
});
