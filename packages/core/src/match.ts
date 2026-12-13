// Decides what may be linked to what (DESIGN 5.2).

import type { Problem } from "./errors";
import { isStream, isVariable, type PortType, type TypeId } from "./types";
import { join, own } from "./util";

/** Tells whether one type is, or extends, another. See `TypeRegistry.isA`. */
export type IsA = (id: TypeId, ancestor: TypeId) => boolean;

/**
 * Can every value from `from` be used by `to`? Returns null if so, otherwise the reason.
 *
 * Ranges are not compared: a value outside the target's range is refused when it arrives.
 * A type variable fits any value type here. `LinkTypes` works out what it stands for.
 */
export function matchTypes(from: PortType, to: PortType, isA: IsA, path = ""): Problem | null {
  const problem = (message: string): Problem => ({ path, message });

  if (isVariable(from) || isVariable(to)) {
    const stream = [from, to].find(isStream);
    return stream ? problem(`${stream.type} is a stream, and a type variable is a value`) : null;
  }
  if (to.type === "any") {
    return isStream(from) ? problem(`${from.type} is a stream, not a value`) : null;
  }

  switch (to.type) {
    case "integer":
    case "number":
      if (from.type !== "integer" && from.type !== to.type) break;
      if (from.unit !== undefined && to.unit !== undefined && from.unit !== to.unit) {
        return problem(`the units differ: ${from.unit} and ${to.unit}`);
      }
      return null;

    case "string":
      if (from.type !== "string" && from.type !== "enum") break;
      return null;

    case "enum": {
      if (from.type !== "enum") break;
      const missing = from.options.filter((option) => !to.options.includes(option));
      return missing.length > 0 ? problem(`the target lacks ${missing.join(", ")}`) : null;
    }

    case "struct":
      if (from.type !== "struct") break;
      for (const [name, target] of Object.entries(to.fields)) {
        const source = own(from.fields, name);
        const at = join(path, name);
        const isRequired = target.default === undefined;
        if (!source) {
          if (isRequired) return { path: at, message: "is required, but the source lacks it" };
          continue;
        }
        if (isRequired && source.default !== undefined) {
          return { path: at, message: "is required, but the source may leave it out" };
        }
        const found = matchTypes(source, target, isA, at);
        if (found) return found;
      }
      return null;

    case "list":
    case "map":
    case "records":
      if (from.type !== to.type) break;
      return matchTypes(from.items, to.items, isA, join(path, "items"));

    case "ref":
      if (from.type !== "ref") break;
      if (to.of === undefined || (from.of !== undefined && isA(from.of, to.of))) return null;
      return problem(`a reference to ${from.of ?? "any object"} is not always to ${to.of}`);

    case "bytes":
      if (from.type !== "bytes") break;
      if (from.mime !== undefined && to.mime !== undefined && from.mime !== to.mime) {
        return problem(`the contents differ: ${from.mime} and ${to.mime}`);
      }
      return null;

    default:
      // Audio and video formats are agreed when the stream opens.
      if (from.type === to.type) return null;
  }
  return problem(
    from.type === "any"
      ? `any cannot be used as ${to.type}; use a Convert operator`
      : `${from.type} cannot be used as ${to.type}`,
  );
}
