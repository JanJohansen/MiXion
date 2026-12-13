// Changes to values, as JSON Merge Patch (RFC 7386, DESIGN 6.1).
//
// Values are never modified. A change gives a new value that shares the unchanged parts.

import type { Json } from "./types";
import { isEqual, isPlainObject, own } from "./util";

type JsonObject = { [key: string]: Json };

/** A new value, sent as whichever is smaller: the whole value or what has changed. */
export type Update = { value: Json } | { patch: Json };

export function applyPatch(target: Json, patch: Json): Json {
  if (!isObject(patch)) return patch;
  const result: JsonObject = isObject(target) ? { ...target } : {};
  for (const [key, change] of Object.entries(patch)) {
    if (change === null) delete result[key];
    else setOwn(result, key, applyPatch(own(result, key) ?? null, change));
  }
  return result;
}

/** The change that turns `before` into `after`, or undefined if they are equal. */
export function diff(before: Json, after: Json): Json | undefined {
  if (!isObject(before) || !isObject(after)) return isEqual(before, after) ? undefined : after;
  const patch: JsonObject = {};
  for (const key of Object.keys(before)) {
    if (!Object.hasOwn(after, key)) setOwn(patch, key, null);
  }
  for (const [key, value] of Object.entries(after)) {
    const old = own(before, key);
    const change = old === undefined ? value : diff(old, value);
    if (change !== undefined) setOwn(patch, key, change);
  }
  return Object.keys(patch).length > 0 ? patch : undefined;
}

/** What to send to somebody who has `before`, or undefined if nothing has changed. */
export function updateFor(before: Json, after: Json): Update | undefined {
  const patch = diff(before, after);
  if (patch === undefined) return undefined;
  const canPatch = isObject(before) && isObject(after);
  return canPatch && weight(patch) < weight(after, weight(patch) + 1) ? { patch } : { value: after };
}

/** A deep copy, without object keys that are undefined. */
export function copyJson(value: Json): Json {
  if (Array.isArray(value)) return value.map(copyJson);
  if (!isObject(value)) return value;
  const result: JsonObject = {};
  for (const [key, item] of Object.entries(value)) {
    if (item !== undefined) setOwn(result, key, copyJson(item));
  }
  return result;
}

/** Roughly how much there is to send. Stops counting at `limit`. */
function weight(value: Json, limit = Infinity): number {
  if (typeof value === "string") return 1 + value.length / 8;
  if (typeof value !== "object" || value === null) return 1;
  let total = 1;
  for (const item of Array.isArray(value) ? value : Object.values(value)) {
    total += 1 + weight(item, limit - total);
    if (total >= limit) break;
  }
  return total;
}

function isObject(value: Json | undefined): value is JsonObject {
  return isPlainObject(value);
}

/** Sets a key that callers choose. Plain assignment would treat "__proto__" specially. */
function setOwn(target: JsonObject, key: string, value: Json): void {
  if (key !== "__proto__") target[key] = value;
  else Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
}
