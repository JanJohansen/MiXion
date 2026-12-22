// The types that a hub or a page knows (DESIGN 4.5).

import { MixionError, type Problem } from "./errors";
import { comparePorts, mergeDefinitions } from "./merge";
import { parseDefinition } from "./parse";
import { resolve, typeId } from "./resolve";
import { STANDARD_TYPES } from "./standard";
import { type Definition, PORT_KINDS, type ResolvedType, type TypeDef, type TypeId } from "./types";
import { isEqual, join } from "./util";

export interface DefineResult {
  status: "stored" | "unchanged" | "merged";
  type: ResolvedType;
  /** The types that are now different: this one, and those that extend it. */
  changed: TypeId[];
  /** What in the given definition is not used: unknown options, and texts that differ. */
  warnings: Problem[];
}

export class TypeRegistry {
  /** Parents are always stored before their children, and a Map keeps that order. */
  #definitions = new Map<TypeId, Definition>();
  #types = new Map<TypeId, ResolvedType>();
  #reserved: ReadonlySet<string> = new Set();

  /** The names of the standard types are reserved. Tests can pass other types, or none. */
  constructor(standardTypes: readonly TypeDef[] = STANDARD_TYPES) {
    for (const def of standardTypes) this.define(def);
    this.#reserved = new Set(standardTypes.map((def) => def.name));
  }

  get(id: TypeId): ResolvedType | undefined {
    return this.#types.get(id);
  }

  list(): ResolvedType[] {
    return [...this.#types.values()];
  }

  /** What was registered for a type, without what it inherits. It can be registered again. */
  definition(id: TypeId): Definition | undefined {
    return this.#definitions.get(id);
  }

  /** Standard types can only change with a new version of the hub. */
  isStandard = (id: TypeId): boolean => this.#reserved.has(id.slice(0, id.lastIndexOf("@")));

  /** True if `id` is `ancestor`, or extends it directly or through other types. */
  isA = (id: TypeId, ancestor: TypeId): boolean =>
    id === ancestor || (this.#types.get(id)?.lineage.includes(ancestor) ?? false);

  /**
   * Adds a type, or merges compatible additions into one that exists. If anything does not
   * fit, it throws a MixionError and nothing is changed. If descriptions, labels or icons differ,
   * `texts` tells whether those that are stored are kept, or replaced by those that are given.
   */
  define(input: TypeDef | Definition, texts: "keep" | "replace" = "keep"): DefineResult {
    const warnings: Problem[] = [];
    const given = parseDefinition(input, warnings);
    const id = typeId(given);
    const isReserved = this.#reserved.has(given.name);
    const stored = this.#definitions.get(id);

    if (!stored) {
      if (isReserved) refuse(id, [RESERVED_NAME]);
      const type = this.#resolve(given);
      this.#definitions.set(id, given);
      this.#types.set(id, type);
      return { status: "stored", type, changed: [id], warnings };
    }

    const storedType = this.#types.get(id)!;
    if (!isEqual(given.extends, stored.extends)) {
      const [was, is] = [stored, given].map((def) => def.extends.join(", ") || "nothing");
      refuse(id, [{ path: "extends", message: `is ${was}, but the new definition has ${is}` }]);
    }
    const problems = comparePorts(storedType, this.#resolve(given));
    if (problems.length > 0) refuse(id, problems);

    const kept = mergeDefinitions(stored, given);
    const replaced = mergeDefinitions(given, stored);
    const merged = texts === "replace" && !isReserved ? replaced : kept;
    if (merged === kept && !isReserved && !isEqual(kept, replaced)) {
      warnings.push({ path: "", message: "is known with other descriptions, labels or icons, which are kept" });
    }
    if (isEqual(merged, stored)) {
      return { status: "unchanged", type: storedType, changed: [], warnings };
    }
    if (isReserved) refuse(id, [RESERVED_NAME]);

    const changed = this.#replace(id, merged);
    return { status: "merged", type: this.#types.get(id)!, changed, warnings };
  }

  /** Replaces a definition, and works out again every type that extends it. */
  #replace(id: TypeId, definition: Definition): TypeId[] {
    const before = this.#types.get(id)!;
    const after = this.#resolve(definition);
    const updated = new Map([[id, after]]);
    const problems: Problem[] = [];

    const added = PORT_KINDS.flatMap((kind) =>
      Object.keys(after[kind])
        .filter((name) => !Object.hasOwn(before[kind], name))
        .map((name) => ({ kind, name })),
    );
    for (const [childId, child] of this.#types) {
      if (childId === id || !child.lineage.includes(id)) continue;
      const childDefinition = this.#definitions.get(childId)!;

      for (const { kind, name } of added) {
        if (Object.hasOwn(childDefinition[kind], name)) {
          problems.push({ path: join(kind, name), message: `is already used by ${childId}` });
        }
      }
      const result = resolve(
        childDefinition,
        childDefinition.extends.map((parent) => updated.get(parent) ?? this.#parent(parent)),
      );
      updated.set(childId, result.type);
      for (const { path, message } of result.problems) {
        if (problems.some((problem) => problem.path === path)) continue;
        problems.push({ path, message: `${message} (in ${childId})` });
      }
    }
    if (problems.length > 0) refuse(id, problems);

    const changed = [...updated].filter(([key, type]) => !isEqual(type, this.#types.get(key)));
    this.#definitions.set(id, definition);
    for (const [key, type] of updated) this.#types.set(key, type);
    return changed.map(([key]) => key);
  }

  #resolve(definition: Definition): ResolvedType {
    const parents = definition.extends.map((id) => this.#parent(id));
    const { type, problems } = resolve(definition, parents);
    if (problems.length > 0) refuse(type.id, problems);
    return type;
  }

  #parent(id: TypeId): ResolvedType {
    const type = this.#types.get(id);
    if (!type) throw new MixionError("type_unknown", `The parent type ${id} is not registered`);
    return type;
  }
}

const RESERVED_NAME: Problem = {
  path: "name",
  message: 'is reserved for a standard type; use a prefix, such as "acme.Lamp"',
};

function refuse(id: TypeId, problems: Problem[]): never {
  throw new MixionError("type_conflict", `${id} cannot be registered`, problems);
}
