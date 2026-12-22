// Turns definitions as people write them into full definitions, and refuses malformed ones.
// Definitions come from other machines, so nothing about the input is taken for granted.

import { MixionError, type Problem } from "./errors";
import {
  type CallerPort,
  type CallPort,
  type Definition,
  type EventPort,
  type Field,
  type Hints,
  MOST_CALL_SECONDS,
  type Port,
  PORT_KINDS,
  type PortType,
  type Texts,
  type TypeId,
} from "./types";
import { isPlainObject, join, type PlainObject } from "./util";
import { checkValue } from "./values";

const TYPE_NAME = /^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z][A-Za-z0-9_-]*)*$/;
const TYPE_ID = /^([^@]+)@([1-9][0-9]*)$/;
const PORT_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
const ICON_NAME = /^[a-z][a-z0-9-]*$/;
const VARIABLE = /^\$[A-Z][A-Za-z0-9]*$/;
const MAX_DEPTH = 16;

interface Context {
  depth: number;
  /** Receives a warning for everything that is ignored. */
  warnings: Problem[];
}

type Reader = (value: unknown, path: string, context: Context) => unknown;

/** The options of each type. Those in `required` must be given. */
const VALUE_TYPES: Record<string, { options: Record<string, Reader>; required?: string }> = {
  boolean: { options: {} },
  integer: { options: { min: number, max: number, step: positive, unit: text } },
  number: { options: { min: number, max: number, step: positive, unit: text } },
  string: { options: { maxLength: count } },
  enum: { options: { options: enumOptions }, required: "options" },
  time: { options: {} },
  color: { options: {} },
  ref: { options: { of: parseTypeId } },
  struct: { options: { fields }, required: "fields" },
  list: { options: { items }, required: "items" },
  map: { options: { items }, required: "items" },
  any: { options: {} },
};

const STREAM_TYPES: typeof VALUE_TYPES = {
  audio: { options: { formats: texts, sampleRate: count, channels: count } },
  video: { options: { formats: texts, maxWidth: count, maxHeight: count, maxFrameRate: positive } },
  text: { options: {} },
  records: { options: { items }, required: "items" },
  bytes: { options: { mime: text } },
};

/** Where a type is used decides what may be written next to its options. */
type Place = "in" | "out" | "field" | "items";

const DEFINITION_KEYS = ["name", "version", "extends", "description", "icon", "tags", ...PORT_KINDS];

/**
 * Unknown options are ignored with a warning, so that a program made for a later version of
 * MiXion can still register its types. Unknown types are refused.
 */
export function parseDefinition(input: unknown, warnings: Problem[] = []): Definition {
  const context: Context = { depth: 0, warnings };
  const def = keepKnown(object(input, ""), "", DEFINITION_KEYS, context);
  if (typeof def.name !== "string" || !TYPE_NAME.test(def.name)) {
    fail("name", 'must be a name such as "Lamp" or "acme.Lamp"');
  }
  if (!Number.isSafeInteger(def.version) || (def.version as number) < 1) {
    fail("version", "must be a whole number from 1");
  }
  const parents = def.extends === undefined ? [] : [def.extends].flat();
  return {
    name: def.name,
    version: def.version as number,
    ...(def.description !== undefined && { description: text(def.description, "description") }),
    ...(def.icon !== undefined && { icon: iconName(def.icon) }),
    extends: [...new Set(parents.map((id) => parseTypeId(id, "extends")))].sort(),
    tags: def.tags === undefined ? [] : [...new Set(texts(def.tags, "tags"))].sort(),
    ins: record(def.ins, "ins", (port, path) => parseType(port, path, "in", context) as Port),
    outs: record(def.outs, "outs", (port, path) => parseType(port, path, "out", context) as Port),
    events: record(def.events, "events", (port, path): EventPort => {
      const event = keepKnown(object(port, path), path, ["label", "description", "detail", "data"], context);
      return { ...textsOf(event, path), ...hintsOf(event, path), data: fields(event.data, join(path, "data"), context) };
    }),
    calls: record(def.calls, "calls", (port, path): CallPort => {
      const known = ["label", "description", "control", "detail", "edit", "seconds", "args", "result"];
      const call = keepKnown(object(port, path), path, known, context);
      return {
        ...textsOf(call, path),
        ...hintsOf(call, path),
        ...editOf(call, path),
        ...(call.seconds !== undefined && { seconds: callSeconds(call.seconds, join(path, "seconds")) }),
        args: fields(call.args, join(path, "args"), context),
        result: fields(call.result, join(path, "result"), context),
      };
    }),
    callers: record(def.callers, "callers", (port, path): CallerPort => {
      const caller = keepKnown(object(port, path), path, ["label", "description", "detail", "args", "result"], context);
      return {
        ...textsOf(caller, path),
        ...hintsOf(caller, path),
        args: fields(caller.args, join(path, "args"), context),
        result: fields(caller.result, join(path, "result"), context),
      };
    }),
  };
}

/** Parses the type of a single in, such as "boolean" or { type: "number", min: 0 }. */
export function parsePortType(input: unknown, warnings: Problem[] = []): PortType {
  return parseType(input, "", "in", { depth: 0, warnings });
}

function parseType(input: unknown, path: string, place: Place, context: Context): PortType {
  if (context.depth > MAX_DEPTH) fail(path, "is nested too deeply");
  const raw: PlainObject = typeof input === "string" ? { type: input } : object(input, path);
  const name = raw.type;
  if (typeof name !== "string") fail(join(path, "type"), "must be the name of a type");

  const isPort = place === "in" || place === "out";
  const allowed = isPort ? { ...VALUE_TYPES, ...STREAM_TYPES } : VALUE_TYPES;
  const isVariable = VARIABLE.test(name);
  if (!isVariable && !Object.hasOwn(allowed, name)) {
    fail(
      join(path, "type"),
      Object.hasOwn(STREAM_TYPES, name)
        ? `${name} is a stream and can only be an input or an output`
        : `"${name}" is not a type`,
    );
  }
  const { options, required } = isVariable ? { options: {} } : allowed[name]!;

  const known = ["type", ...Object.keys(options)];
  if (place !== "items") known.push("label", "description", "default");
  if (isPort) known.push("persist", "control");
  if (place === "in") known.push("multi", "setting", "edit");
  if (place === "out") known.push("detail");
  const given = keepKnown(raw, path, known, context);
  if (required && given[required] === undefined) fail(join(path, required), "is missing");

  const result: PlainObject = { type: name, ...textsOf(given, path), ...hintsOf(given, path), ...editOf(given, path) };
  for (const [option, read] of Object.entries<Reader>(options)) {
    if (given[option] !== undefined) {
      result[option] = read(given[option], join(path, option), context);
    }
  }
  if ((result.min as number) > (result.max as number)) fail(path, "min is larger than max");

  for (const option of ["multi", "setting", "persist"]) {
    if (given[option] !== undefined && typeof given[option] !== "boolean") {
      fail(join(path, option), "must be true or false");
    }
  }
  if (given.multi) result.multi = true;
  if (given.setting) result.setting = true;
  if (given.persist === false) result.persist = false;

  // A default of null is the same as no default (DESIGN 4.1).
  if (given.default !== undefined && given.default !== null) {
    const at = join(path, "default");
    if (isVariable) fail(at, "is not possible, since links decide the type");
    const problem = checkValue(result as PortType, given.default);
    if (problem) fail(problem.path ? join(at, problem.path) : at, problem.message);
    result.default = JSON.parse(JSON.stringify(given.default)); // the caller keeps its own copy
  }
  return result as PortType;
}

/** Reads a type id, such as "Lamp@1". */
export function parseTypeId(input: unknown, path = ""): TypeId {
  const [, name, version] = (typeof input === "string" && TYPE_ID.exec(input)) || [];
  if (!name || !TYPE_NAME.test(name) || !Number.isSafeInteger(Number(version))) {
    fail(path, 'must be a type with a version, such as "Lamp@1"');
  }
  return input as TypeId;
}

// --- Readers ---

function fields(input: unknown, path: string, context: Context): Record<string, Field> {
  return record(input, path, (field, at) => parseType(field, at, "field", deeper(context)) as Field);
}

function items(input: unknown, path: string, context: Context): PortType {
  return parseType(input, path, "items", deeper(context));
}

function deeper(context: Context): Context {
  return { ...context, depth: context.depth + 1 };
}

function record<T>(input: unknown, path: string, read: (value: unknown, path: string) => T) {
  const result: Record<string, T> = {};
  if (input === undefined) return result;
  for (const [name, value] of Object.entries(object(input, path))) {
    if (!PORT_NAME.test(name)) {
      fail(join(path, name), "is not a valid name; use letters, digits and _, starting with a letter");
    }
    result[name] = read(value, join(path, name));
  }
  return result;
}

function object(input: unknown, path: string): PlainObject {
  return isPlainObject(input) ? input : fail(path, "must be an object");
}

function text(input: unknown, path: string): string {
  return typeof input === "string" && input !== "" ? input : fail(path, "must be a text");
}

function iconName(input: unknown): string {
  return typeof input === "string" && ICON_NAME.test(input) ? input : fail("icon", 'must be a name such as "timer"');
}

function texts(input: unknown, path: string): string[] {
  return Array.isArray(input)
    ? input.map((item, index) => text(item, join(path, index)))
    : fail(path, "must be a list of texts");
}

function enumOptions(input: unknown, path: string): string[] {
  const options = texts(input, path);
  if (options.length === 0) fail(path, "must not be empty");
  if (new Set(options).size < options.length) fail(path, "has the same option twice");
  return options;
}

/** What tells an editor how to show a port. */
function hintsOf(given: PlainObject, path: string): Pick<Hints, "control" | "detail"> {
  const result: Pick<Hints, "control" | "detail"> = {};
  for (const key of ["control", "detail"] as const) {
    if (given[key] !== undefined && typeof given[key] !== "boolean") fail(join(path, key), "must be true or false");
    if (given[key]) result[key] = true;
  }
  return result;
}

function editOf(given: PlainObject, path: string): { edit?: true } {
  if (given.edit !== undefined && typeof given.edit !== "boolean") fail(join(path, "edit"), "must be true or false");
  return given.edit ? { edit: true } : {};
}

function textsOf(given: PlainObject, path: string): Texts {
  const result: Texts = {};
  for (const key of ["label", "description"] as const) {
    if (given[key] !== undefined) result[key] = text(given[key], join(path, key));
  }
  return result;
}

function number(input: unknown, path: string): number {
  return Number.isFinite(input) ? (input as number) : fail(path, "must be a number");
}

function positive(input: unknown, path: string): number {
  return number(input, path) > 0 ? (input as number) : fail(path, "must be larger than 0");
}

function count(input: unknown, path: string): number {
  return Number.isSafeInteger(input) && (input as number) > 0
    ? (input as number)
    : fail(path, "must be a whole number from 1");
}

function callSeconds(input: unknown, path: string): number {
  const seconds = number(input, path);
  return seconds >= 1 && seconds <= MOST_CALL_SECONDS ? seconds : fail(path, `must be from 1 to ${MOST_CALL_SECONDS}`);
}

/** Leaves out unknown options and warns about them, since they can be spelling mistakes. */
function keepKnown(
  given: PlainObject,
  path: string,
  known: readonly string[],
  { warnings }: Context,
): PlainObject {
  const result: PlainObject = {};
  for (const [key, value] of Object.entries(given)) {
    if (known.includes(key)) result[key] = value;
    else warnings.push({ path: join(path, key), message: "is not a known option here; ignored" });
  }
  return result;
}

function fail(path: string, message: string): never {
  throw new MixionError("invalid_value", "The type definition is not valid", [{ path, message }]);
}
