// Checks links, and works out what type variables represent (DESIGN 5.3 and 9).

import type { Problem } from "./errors";
import { type IsA, matchTypes } from "./match";
import {
  type Field,
  isVariable,
  type PortType,
  type ResolvedType,
  type ValueType,
} from "./types";
import { join, own } from "./util";

/** One port on one object: { object: "flow/fallback", type, port: "ins.value" }. */
export interface PortRef {
  object: string;
  type: ResolvedType;
  port: string;
}

/** One end of a link. Events, calls and call outputs carry a struct with their data or arguments. */
interface End {
  object: string;
  type: PortType;
}

interface Link {
  from: End;
  to: End;
  /** Where a problem is: "result" for the result of a call, and otherwise empty. */
  path: string;
}

/** What each variable stands for, by object and name: "flow/fallback#$T". */
type Bindings = Map<string, ValueType>;

/**
 * Keeps track of the type variables of linked objects.
 *
 * Types also spread through links between generic objects. If a Fallback is linked to a Select
 * before either has a type, the first boolean linked to one of them decides both.
 */
export class LinkTypes {
  /**
   * Only links that involve a type variable, in the order they were made. A link from a call output
   * has two parts: the arguments, and the result in the opposite direction.
   */
  #links = new Map<string, Link[]>();
  #bindings: Bindings = new Map();

  constructor(readonly isA: IsA) {}

  /** Adds a link. Returns null if it fits, otherwise the reason, and then nothing is changed. */
  link(id: string, fromRef: PortRef, toRef: PortRef): Problem | null {
    const isFromEvent = fromRef.port.startsWith("events.");
    const isFromCaller = fromRef.port.startsWith("callers.");
    const isCall = (isFromEvent || isFromCaller) && toRef.port.startsWith("calls.");
    const isToIn = toRef.port.startsWith("ins.") && (isFromEvent || fromRef.port.startsWith("outs."));
    if (!isCall && !isToIn) {
      return { path: "", message: "a link goes from an output to an input, from an event to an input or a call, or from a call output to a call" };
    }
    const event = endOf(fromRef);
    const to = endOf(toRef);
    const from = event && isFromEvent && isToIn ? valueOf(event) : event;
    if (event && !from) return { path: "", message: "an event must carry exactly one value to set an input" };
    if (isFromEvent && to && "multi" in to.type && to.type.multi) {
      return { path: "", message: "this input combines values that it follows, and an event is over at once" };
    }
    if (!from || !to) {
      const missing = from ? toRef : fromRef;
      return { path: "", message: `${missing.type.id} has no ${missing.port}` };
    }

    // A call without required arguments accepts any event and any call output. When the call is made,
    // a value that does not fit an optional argument must be left out.
    const takesAny = isCall && to.type.type === "struct" && Object.values(to.type.fields).every((arg) => arg.default !== undefined);
    const parts: Link[] = takesAny ? [] : [{ from, to, path: "" }];
    if (isFromCaller) parts.push({ from: resultOf(toRef, true)!, to: resultOf(fromRef)!, path: "result" });

    const open: Link[] = [];
    for (const part of parts) {
      if (hasVariable(part.from.type) || hasVariable(part.to.type)) {
        open.push(part);
        continue;
      }
      const problem = matchTypes(part.from.type, part.to.type, this.isA, part.path);
      if (problem) return problem;
    }
    if (open.length === 0) return null;

    const bindings = new Map(this.#bindings);
    const problem = this.#solve([...[...this.#links.values()].flat(), ...open], bindings);
    if (problem) return problem;
    this.#links.set(id, open);
    this.#bindings = bindings;
    return null;
  }

  /** Removes a link. Variables that no remaining link decides become free again. */
  unlink(id: string): void {
    if (!this.#links.delete(id)) return;
    const bindings: Bindings = new Map();
    const links: Link[] = [];
    for (const link of [...this.#links.values()].flat()) {
      links.push(link);
      // The remaining links can need a type that only the removed one gave, for example when
      // it came from an `any`. The types they have now still fit, so those are kept.
      if (this.#solve(links, bindings)) return;
    }
    this.#bindings = bindings;
  }

  /** The type of a port with its variables replaced. Those still free remain as they are. */
  typeOf(ref: PortRef): PortType | undefined {
    const end = endOf(ref);
    return end && replace(end, this.#bindings);
  }

  /** The result of a call or a call output, with its variables replaced. */
  resultOf(ref: PortRef): Record<string, Field> | undefined {
    const end = resultOf(ref);
    const type = end && replace(end, this.#bindings);
    return type?.type === "struct" ? type.fields : undefined;
  }

  /** Fills in `bindings` until every link fits, or returns why one does not. */
  #solve(links: Link[], bindings: Bindings): Problem | null {
    // Ends because a variable changes at most twice: when it gets a type, and when that widens.
    for (let isDone = false; !isDone; ) {
      isDone = true;
      const bind = (end: End, type: PortType) => {
        bindings.set(variableKey(end), withoutRanges(type as ValueType));
        isDone = false;
      };
      for (const { from, to, path } of links) {
        const problem = this.#fit(from, to, bindings, bind, path);
        if (problem) return problem;
      }
    }
    return null;
  }

  #fit(
    from: End,
    to: End,
    bindings: Bindings,
    bind: (end: End, type: PortType) => void,
    path: string,
  ): Problem | null {
    const source = replace(from, bindings);
    const target = replace(to, bindings);

    // Look inside structs, lists and maps first, since their parts can contain variables.
    for (const [name, type] of partsOf(to.type)) {
      // If `from` is itself a variable, its parts are those of the type it stands for.
      const part = partsOf(isVariable(from.type) ? source : from.type).get(name);
      if (!part || source.type !== target.type) continue;
      const problem = this.#fit(
        { object: from.object, type: part },
        { object: to.object, type },
        bindings,
        bind,
        join(path, name),
      );
      if (problem) return problem;
    }

    const problem = matchTypes(replace(from, bindings), replace(to, bindings), this.isA, path);
    if (problem) {
      const wider = isVariable(to.type) && widen(target);
      if (!wider || matchTypes(source, wider, this.isA)) return problem;
      bind(to, wider);
    } else if (isVariable(target)) {
      if (!hasVariable(source)) bind(to, source);
    } else if (isVariable(source)) {
      // A target of type `any` accepts everything, so it does not decide the type.
      if (!hasVariable(target) && target.type !== "any") bind(from, target);
    }
    return null;
  }
}

/** An event can set an input if its data is one value, whatever that is called. */
function valueOf({ object, type }: End): End | undefined {
  const fields = type.type === "struct" ? Object.values(type.fields) : [];
  return fields.length === 1 ? { object, type: fields[0]! } : undefined;
}

function endOf({ object, type, port }: PortRef): End | undefined {
  const dot = port.indexOf(".");
  const [kind, name] = [port.slice(0, dot), port.slice(dot + 1)];
  if (kind === "ins" || kind === "outs") {
    const found = own(type[kind], name);
    return found && { object, type: found };
  }
  const fields =
    kind === "events"
      ? own(type.events, name)?.data
      : kind === "calls" || kind === "callers"
        ? own(type[kind], name)?.args
        : undefined;
  return fields && { object, type: { type: "struct", fields } };
}

/** `isFilled` is for the one that gives the result: the hub fills in the defaults, so every value is there. */
function resultOf({ object, type, port }: PortRef, isFilled = false): End | undefined {
  const dot = port.indexOf(".");
  const [kind, name] = [port.slice(0, dot), port.slice(dot + 1)];
  const found = kind === "calls" || kind === "callers" ? own(type[kind], name)?.result : undefined;
  if (!found) return undefined;
  const fields = isFilled ? mapValues(found, ({ default: _, ...field }) => field as Field) : found;
  return { object, type: { type: "struct", fields } };
}

/** The types inside a struct, list, map or records, by name. */
function partsOf(type: PortType): Map<string, ValueType> {
  if (type.type === "struct") return new Map(Object.entries(type.fields));
  return new Map("items" in type ? [["items", type.items]] : []);
}

function replace({ object, type }: End, bindings: Bindings): PortType {
  if (!hasVariable(type)) return type;
  if (isVariable(type)) {
    const { type: _, ...texts } = type;
    const bound = bindings.get(variableKey({ object, type }));
    return bound ? { ...bound, ...texts } : type;
  }
  const inner = (part: ValueType) => replace({ object, type: part }, bindings) as ValueType;
  if (type.type === "struct") {
    return { ...type, fields: mapValues(type.fields, (field) => inner(field)) };
  }
  return "items" in type ? { ...type, items: inner(type.items) } : type;
}

function variableKey({ object, type }: End): string {
  return `${object}#${type.type}`;
}

function hasVariable(type: PortType): boolean {
  return isVariable(type) || [...partsOf(type).values()].some(hasVariable);
}

/** The next wider type, if there is one. */
function widen(type: PortType): ValueType | undefined {
  if (type.type === "integer") return withoutRanges({ ...type, type: "number" });
  return type.type === "enum" ? { type: "string" } : undefined;
}

/**
 * The part of a port's type that a variable takes over. Ranges and texts belong to the port:
 * if a Select node took the range of its first link, it would refuse values from the next.
 */
function withoutRanges(type: ValueType): ValueType {
  switch (type.type) {
    case "integer":
    case "number":
      return { type: type.type, ...(type.unit !== undefined && { unit: type.unit }) };
    case "enum":
      return { type: "enum", options: type.options };
    case "ref":
      return { type: "ref", ...(type.of !== undefined && { of: type.of }) };
    case "list":
    case "map":
      return { type: type.type, items: withoutRanges(type.items) };
    case "struct":
      // The default is kept, since it decides whether the field may be left out.
      return {
        type: "struct",
        fields: mapValues(type.fields, (field) => ({
          ...withoutRanges(field),
          ...(field.default !== undefined && { default: field.default }),
        })),
      };
    default:
      return { type: type.type } as ValueType;
  }
}

function mapValues(fields: Record<string, Field>, change: (field: Field) => Field) {
  return Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, change(field)]));
}
