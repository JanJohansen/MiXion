// Compares and merges two versions of the same definition (DESIGN 4.4 and 4.5).
//
// The ports must not depend on which one came first, since old and new clients connect in any
// order. Every rule for them is therefore symmetric: what one side may add, the other side may
// leave out. Only for texts does it matter which one is `a`.

import type { Problem } from "./errors";
import {
  CALL_SECONDS,
  type CallerPort,
  type CallPort,
  type Definition,
  type EventPort,
  type Field,
  isStream,
  type Port,
  PORT_KINDS,
  type PortKind,
  type Ports,
} from "./types";
import { isEqual, isPlainObject, join, own, type PlainObject } from "./util";

export type AnyPort = Port | EventPort | CallPort | CallerPort;

/** The keys under which a port or a field holds named fields. */
const FIELD_KEYS = ["fields", "data", "args", "result"];

/** They can be added to a port later, without a new version. */
export const HINTS = ["setting", "persist", "control", "detail"] as const;

/**
 * Merges two definitions of the same type. Use `comparePorts` first to see if they fit. If both have
 * a description, a label or an icon, that of `a` is used.
 */
export function mergeDefinitions(a: Definition, b: Definition): Definition {
  const description = a.description ?? b.description;
  const icon = a.icon ?? b.icon;
  return {
    name: a.name,
    version: a.version,
    ...(description !== undefined && { description }),
    ...(icon !== undefined && { icon }),
    extends: a.extends,
    tags: mergeTags(a.tags, b.tags),
    ...mergePorts(a, b, []),
  };
}

/** Lists the differences that would need a new version. Both sides include inherited ports. */
export function comparePorts(stored: Ports, given: Ports): Problem[] {
  const problems: Problem[] = [];
  mergePorts(stored, given, problems);
  return problems;
}

/** The same for an object that gets another type: only the ports that both have must fit. */
export function compareShared(before: Ports, after: Ports): Problem[] {
  const shared = (from: Ports, other: Ports) =>
    Object.fromEntries(
      PORT_KINDS.map((kind) => [kind, Object.fromEntries(Object.entries(from[kind]).filter(([name]) => Object.hasOwn(other[kind], name)))]),
    ) as unknown as Ports;
  return comparePorts(shared(before, after), shared(after, before));
}

function mergePorts(a: Ports, b: Ports, problems: Problem[]): Ports {
  const merged: Partial<Record<PortKind, Record<string, AnyPort>>> = {};
  for (const kind of PORT_KINDS) {
    merged[kind] = mergeRecords<AnyPort>(a[kind], b[kind], kind, problems, (port) =>
      (kind !== "ins" && kind !== "outs") || isStream(port as Port) || hasDefault(port as Port),
    );
  }
  return merged as Ports;
}

/** Merges two versions of one port or field, and adds what does not fit to `problems`. */
export function mergePort<T extends AnyPort | Field>(
  a: T,
  b: T,
  path: string,
  problems: Problem[],
): T {
  const left: PlainObject = { ...a };
  const right: PlainObject = { ...b };
  const merged: PlainObject = { ...right, ...left };
  for (const key of Object.keys(merged)) {
    const x = left[key];
    const y = right[key];
    const at = join(path, key);
    if (key === "label" || key === "description") {
      merged[key] = x ?? y;
    } else if ((HINTS as readonly string[]).includes(key)) {
      merged[key] = x ?? y; // Each has only one possible value, so the order does not matter.
    } else if (key === "seconds") {
      // The longest time, so that the order does not matter.
      const longest = Math.max(...[x, y].map((seconds) => (seconds as number | undefined) ?? CALL_SECONDS));
      if (longest === CALL_SECONDS && (x === undefined || y === undefined)) delete merged[key];
      else merged[key] = longest;
    } else if (key === "items" && x && y) {
      merged[key] = mergePort(x as Field, y as Field, at, problems);
    } else if (FIELD_KEYS.includes(key) && x && y) {
      merged[key] = mergeRecords(
        x as Record<string, Field>,
        y as Record<string, Field>,
        at,
        problems,
        (field) => (key === "args" || key === "result") && hasDefault(field),
      );
    } else if (!isEqual(x, y)) {
      problems.push({ path: at, message: `is ${show(x)}, but the new definition has ${show(y)}` });
    }
  }
  return merged as T;
}

/** Merges by name. `mayAdd` tells whether an item that only one side has is acceptable. */
function mergeRecords<T extends AnyPort | Field>(
  a: Record<string, T>,
  b: Record<string, T>,
  path: string,
  problems: Problem[],
  mayAdd: (item: T) => boolean,
): Record<string, T> {
  const merged: Record<string, T> = {};
  for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = own(a, name);
    const y = own(b, name);
    const at = join(path, name);
    if (x && y) {
      merged[name] = mergePort(x, y, at, problems);
      continue;
    }
    const item = (x ?? y) as T;
    merged[name] = item;
    if (!mayAdd(item)) {
      const change = x ? "cannot be left out" : "cannot be added";
      problems.push({ path: at, message: `${change} without a new version` });
    }
  }
  return merged;
}

/** True if two ports differ at most in their texts and hints. */
export function isSamePort(a: AnyPort, b: AnyPort): boolean {
  return isEqual(withoutTexts(a), withoutTexts(b));
}

export function mergeTags(...tags: string[][]): string[] {
  return [...new Set(tags.flat())].sort();
}

function hasDefault(item: { default?: unknown }): boolean {
  return item.default !== undefined;
}

/** Removes labels, descriptions, hints and the time of a call, also from fields. A field may itself be named "label". */
function withoutTexts(port: AnyPort | Field): PlainObject {
  const rest: PlainObject = { ...port };
  delete rest.label;
  delete rest.description;
  delete rest.seconds;
  for (const key of HINTS) delete rest[key];
  for (const key of FIELD_KEYS) {
    const fields = rest[key];
    if (!isPlainObject(fields)) continue;
    rest[key] = Object.fromEntries(
      Object.entries(fields).map(([name, field]) => [name, withoutTexts(field as Field)]),
    );
  }
  if (rest.items) rest.items = withoutTexts(rest.items as Field);
  return rest;
}

function show(value: unknown): string {
  return value === undefined ? "not set" : JSON.stringify(value);
}
