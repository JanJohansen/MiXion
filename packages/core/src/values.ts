// Checks values against value types (DESIGN 5.1).

import type { Problem } from "./errors";
import { isStream, isVariable, type PortType } from "./types";
import { isPlainObject, join, own } from "./util";

/** Values come from other machines, so nesting is limited to protect the stack. */
const MAX_DEPTH = 64;

/**
 * Returns the first problem, or null if the value fits.
 *
 * `null` means "not set" and is accepted for any type, but only as the whole value. Inside a
 * value, whatever is not set is left out, because `null` deletes when changes are sent (6.1).
 */
export function checkValue(type: PortType, value: unknown): Problem | null {
  if (isStream(type)) return { path: "", message: `${type.type} is a stream and has no value` };
  if (value === null) return null;
  return check(type, value, "", 0);
}

/**
 * Checks only what a change has touched, so that one new entry in a large map is cheap.
 * `before` must be valid, and `after` the result of applying `patch` to it.
 */
export function checkPatched(
  type: PortType,
  before: unknown,
  after: unknown,
  patch: unknown,
  path = "",
): Problem | null {
  const hasParts = type.type === "map" || type.type === "struct";
  if (!hasParts || !isPlainObject(before) || !isPlainObject(after) || !isPlainObject(patch)) {
    const problem = after === undefined ? null : checkValue(type, after);
    return problem && { path: problem.path ? join(path, problem.path) : path, message: problem.message };
  }
  for (const key of Object.keys(patch)) {
    const at = join(path, key);
    const field = type.type === "struct" ? own(type.fields, key) : undefined;
    const part = type.type === "struct" ? field : type.items;
    if (!part) continue;
    const item = own(after, key);
    if (item === undefined) {
      if (!field || field.default !== undefined) continue;
      return { path: at, message: "is missing" };
    }
    const problem = checkPatched(part, own(before, key), item, own(patch, key), at);
    if (problem) return problem;
  }
  return null;
}

function check(type: PortType, value: unknown, path: string, depth: number): Problem | null {
  const problem = (message: string): Problem => ({ path, message });

  if (depth > MAX_DEPTH) return problem("is nested too deeply");
  if (value === null) return problem("null is not allowed inside a value; leave it out");
  // A variable that no link has decided yet can be anything.
  if (isVariable(type)) return checkJson(value, path, depth);

  switch (type.type) {
    case "boolean":
      return typeof value === "boolean" ? null : problem("must be true or false");

    case "integer":
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return problem("must be a number");
      if (type.type === "integer" && !Number.isInteger(value)) {
        return problem("must be a whole number");
      }
      if (type.min !== undefined && value < type.min) return problem(`must be at least ${type.min}`);
      if (type.max !== undefined && value > type.max) return problem(`must be at most ${type.max}`);
      return null;

    case "string":
      if (typeof value !== "string") return problem("must be a string");
      if (type.maxLength !== undefined && isLongerThan(value, type.maxLength)) {
        return problem(`must be at most ${type.maxLength} characters`);
      }
      return null;

    case "enum":
      return typeof value === "string" && type.options.includes(value)
        ? null
        : problem(`must be one of ${type.options.join(", ")}`);

    case "time":
      return Number.isInteger(value) ? null : problem("must be whole milliseconds since 1970");

    case "color":
      return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
        ? null
        : problem("must be a color such as #ff8800");

    case "ref":
      // Whether the object exists and has the right type is checked where objects are known.
      return typeof value === "string" && value !== "" ? null : problem("must be an object id");

    case "struct":
      if (!isPlainObject(value)) return problem("must be an object");
      for (const [name, field] of Object.entries(type.fields)) {
        const item = own(value, name);
        if (item === undefined) {
          if (field.default !== undefined) continue;
          return { path: join(path, name), message: "is missing" };
        }
        const found = check(field, item, join(path, name), depth + 1);
        if (found) return found;
      }
      return null; // Extra fields are ignored, as when linking to a smaller struct.

    case "list":
      if (!Array.isArray(value)) return problem("must be a list");
      return first(value.entries(), (item, key) => check(type.items, item, join(path, key), depth + 1));

    case "map":
      if (!isPlainObject(value)) return problem("must be an object");
      return first(Object.entries(value), (item, key) =>
        check(type.items, item, join(path, key), depth + 1),
      );

    case "any":
      return checkJson(value, path, depth);

    default:
      return problem(`${type.type} is a stream and has no value`);
  }
}

function checkJson(value: unknown, path: string, depth: number): Problem | null {
  if (depth > MAX_DEPTH) return { path, message: "is nested too deeply" };
  if (value === null) {
    return { path, message: "null is not allowed inside a value; leave it out" };
  }
  if (typeof value === "string" || typeof value === "boolean" || Number.isFinite(value)) return null;

  const checkItem = (item: unknown, key: string | number) =>
    checkJson(item, join(path, key), depth + 1);
  if (Array.isArray(value)) return first(value.entries(), checkItem);
  if (isPlainObject(value)) return first(Object.entries(value), checkItem);
  return { path, message: "cannot be sent as JSON" };
}

function first<K>(
  entries: Iterable<[K, unknown]>,
  checkItem: (item: unknown, key: K) => Problem | null,
): Problem | null {
  for (const [key, item] of entries) {
    const found = checkItem(item, key);
    if (found) return found;
  }
  return null;
}

/** Counts Unicode characters, so that every language gets the same answer. */
function isLongerThan(text: string, max: number): boolean {
  return text.length > max && [...text].length > max;
}
