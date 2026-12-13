export type PlainObject = Record<string, unknown>;

/** True for objects that JSON could have produced, so not arrays, dates or class instances. */
export function isPlainObject(value: unknown): value is PlainObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  // The second test accepts objects from another realm, such as an iframe.
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}

/** Reads a key that callers choose, so that "constructor" does not find Object's own. */
export function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** Compares JSON values. The order of keys in an object does not matter. */
export function isEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b) || a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => isEqual(item, b[index]));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && isEqual(a[key], b[key]))
  );
}

export function join(path: string, key: string | number): string {
  return path ? `${path}.${key}` : String(key);
}
