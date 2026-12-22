// Works out everything a type has, parents included (DESIGN 4.3).

import type { Problem } from "./errors";
import { type AnyPort, HINTS, isSamePort, mergePort, mergeTags } from "./merge";
import { type CallPort, type Definition, type Port, PORT_KINDS, type ResolvedType, type TypeId } from "./types";
import { join, own } from "./util";

/** An input and a call may not share a name, and neither may an output, an event and a call output (DESIGN 4.1). */
const SEPARATE_NAMES = [
  ["ins", "calls"],
  ["outs", "events"],
  ["outs", "callers"],
  ["events", "callers"],
] as const;

export function typeId(def: { name: string; version: number }): TypeId {
  return `${def.name}@${def.version}`;
}

export function resolve(
  def: Definition,
  parents: ResolvedType[],
): { type: ResolvedType; problems: Problem[] } {
  const problems: Problem[] = [];
  const id = typeId(def);
  const icon = def.icon ?? parents.find((parent) => parent.icon)?.icon;
  const type: ResolvedType = {
    id,
    name: def.name,
    version: def.version,
    ...(def.description !== undefined && { description: def.description }),
    ...(icon !== undefined && { icon }),
    lineage: lineageOf(id, parents),
    tags: mergeTags(def.tags, ...parents.map((parent) => parent.tags)),
    ins: {},
    outs: {},
    events: {},
    calls: {},
    callers: {},
  };

  for (const kind of PORT_KINDS) {
    const ports: Record<string, AnyPort> = type[kind];
    const origins = new Map<string, TypeId>();

    for (const parent of parents) {
      for (const [name, port] of Object.entries<AnyPort>(parent[kind])) {
        const existing = own(ports, name);
        if (!existing) {
          ports[name] = port;
          origins.set(name, parent.id);
        } else if (isSamePort(existing, port)) {
          ports[name] = mergePort(existing, port, "", []); // only texts and hints can differ
        } else {
          problems.push({
            path: join(kind, name),
            message: `is defined differently by ${origins.get(name)} and ${parent.id}`,
          });
        }
      }
    }

    for (const [name, port] of Object.entries<AnyPort>(def[kind])) {
      const inherited = own(ports, name);
      if (inherited && !isOverride(inherited, port)) {
        problems.push({
          path: join(kind, name),
          message: "is inherited, so only its default, label and description can be changed",
        });
      } else {
        ports[name] = inherited ? override(inherited, port) : port;
      }
    }
  }

  for (const [left, right] of SEPARATE_NAMES) {
    for (const name of Object.keys(type[left])) {
      if (Object.hasOwn(type[right], name)) {
        problems.push({ path: join(left, name), message: `has the same name as ${right}.${name}` });
      }
    }
  }
  return { type, problems };
}

/** A child may change the default, texts, hints and `seconds` of an inherited port, nothing else. */
function isOverride(parent: AnyPort, child: AnyPort): boolean {
  // Compare as if neither had a default.
  const original = { ...parent, default: undefined };
  const problems: Problem[] = [];
  const merged = mergePort(original, { ...child, default: undefined }, "", problems);
  // The parent may have an argument that the child lacks, since it can have been added after
  // the child was written. The child may not have one that the parent lacks.
  return problems.length === 0 && isSamePort(merged, original);
}

function override(parent: AnyPort, child: AnyPort): AnyPort {
  const result: Port = { ...(parent as Port) };
  const { label, description, default: value } = child as Port;
  const { seconds } = child as CallPort;
  if (label !== undefined) result.label = label;
  if (description !== undefined) result.description = description;
  if (value !== undefined) result.default = value;
  if (seconds !== undefined) (result as unknown as CallPort).seconds = seconds;
  for (const hint of HINTS) {
    if ((child as Port)[hint] !== undefined) Object.assign(result, { [hint]: (child as Port)[hint] });
  }
  return result;
}

/** The type itself, then its parents, then their ancestors, each once. */
function lineageOf(id: TypeId, parents: ResolvedType[]): TypeId[] {
  const direct = parents.map((parent) => parent.id);
  return [...new Set([id, ...direct, ...parents.flatMap((parent) => parent.lineage)])];
}
