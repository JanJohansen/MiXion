// The parts of the Explorer that can be tested without a browser.

import {
  ACTIONS,
  type IsA,
  isStream,
  isVariable,
  type Json,
  LinkTypes,
  type LinkInfo,
  type Permissions,
  type PortKind,
  type PortType,
  type ResolvedType,
} from "@mixion/core";

/** Ins and calls receive. Outs and events send. */
export const COUNTERPART: Record<PortKind, PortKind> = {
  ins: "outs",
  outs: "ins",
  events: "calls",
  calls: "events",
};

export interface LinkEnd {
  object: string;
  type: ResolvedType;
  port: string;
}

export interface Candidate {
  ref: string;
  port: string;
  /** Why it cannot be chosen, although the type fits. */
  obstacle: string | null;
}

/** The ports of one object that could be linked to `end`. The hub has the last word. */
export function candidates(
  end: LinkEnd,
  object: string,
  type: ResolvedType,
  linksByPort: Map<string, LinkInfo[]>,
  isA: IsA,
): Candidate[] {
  const kind = end.port.split(".")[0] as PortKind;
  const isSource = kind === "outs" || kind === "events";
  const result: Candidate[] = [];
  for (const name of Object.keys(type[COUNTERPART[kind]])) {
    const other: LinkEnd = { object, type, port: `${COUNTERPART[kind]}.${name}` };
    const [from, to] = isSource ? [end, other] : [other, end];
    if (from.object === to.object) continue;
    if (new LinkTypes(isA).link("test", from, to) !== null || usesStream(other)) continue;
    const ref = `${object}#${other.port}`;
    result.push({ ref, port: other.port, obstacle: obstacleFor(from, to, linksByPort) });
  }
  return result;
}

function obstacleFor(from: LinkEnd, to: LinkEnd, linksByPort: Map<string, LinkInfo[]>): string | null {
  const links = linksByPort.get(`${to.object}#${to.port}`) ?? [];
  if (links.some((link) => link.from === `${from.object}#${from.port}`)) return "linked already";
  const name = to.port.slice("ins.".length);
  if (to.port.startsWith("ins.") && links.length > 0 && !to.type.ins[name]?.multi) {
    return "has another link";
  }
  return null;
}

function usesStream({ type, port }: LinkEnd): boolean {
  const [kind, name] = port.split(".") as [PortKind, string];
  return (kind === "ins" || kind === "outs") && isStream(type[kind][name]!);
}

/** A short text for a type, such as "number 0–100 %" or "list of Lamp@1". */
export function describeType(type: PortType): string {
  if (isVariable(type)) return `${type.type}, decided by links`;
  switch (type.type) {
    case "integer":
    case "number": {
      const { min, max, unit } = type;
      const range =
        min !== undefined && max !== undefined
          ? ` ${min}–${max}`
          : min !== undefined
            ? ` from ${min}`
            : max !== undefined
              ? ` up to ${max}`
              : "";
      return `${type.type}${range}${unit ? ` ${unit}` : ""}`;
    }
    case "string":
      return type.maxLength ? `string, at most ${type.maxLength}` : "string";
    case "enum":
      return type.options.join(" | ");
    case "ref":
      return `reference to ${type.of ?? "any object"}`;
    case "list":
    case "map":
    case "records":
      return `${type.type} of ${describeType(type.items)}`;
    case "struct":
      return `{ ${Object.entries(type.fields)
        .map(([name, field]) => `${name}${field.default === undefined ? "" : "?"}: ${describeType(field)}`)
        .join(", ")} }`;
    default:
      return type.type;
  }
}

/** A value to begin with when somebody fills in a form. */
export function initialValue(type: PortType & { default?: Json }): Json {
  if (type.default !== undefined) return type.default;
  switch (type.type) {
    case "boolean":
      return false;
    case "integer":
    case "number":
      return Math.min(Math.max(0, type.min ?? 0), type.max ?? Infinity);
    case "string":
      return "";
    case "enum":
      return type.options[0]!;
    case "time":
      return Date.now();
    case "color":
      return "#ffffff";
    case "struct":
      return Object.fromEntries(
        Object.entries(type.fields).map(([name, field]) => [name, initialValue(field)]),
      );
    case "list":
      return [];
    case "map":
      return {};
    default:
      return null;
  }
}

export function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 1000) / 1000);
}

export function formatTime(time: number): string {
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return String(time);
  const isToday = date.toDateString() === new Date().toDateString();
  return isToday ? date.toLocaleTimeString() : date.toLocaleString();
}

/** For <input type="datetime-local">, which wants local time without a zone. */
export function toLocalInput(time: number | null): string {
  if (time === null) return "";
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(time - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

/** Groups objects by the device that owns them, which is the first part of their id. */
export function groupByDevice<T extends { descriptor: { id: string; name: string } }>(items: T[]) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const device = item.descriptor.id.split("/", 1)[0]!;
    groups.set(device, [...(groups.get(device) ?? []), item]);
  }
  const byName = (a: T, b: T) => a.descriptor.name.localeCompare(b.descriptor.name);
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([device, members]) => ({ device, items: members.sort(byName) }));
}

export function matchesText(search: string, ...texts: (string | undefined)[]): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const all = texts.join(" ").toLowerCase();
  return words.every((word) => all.includes(word));
}

/** Such as "share Lamp; read and control everything". */
export function describePermissions(permissions: Permissions): string {
  const groups = new Map<string, string[]>();
  for (const action of ACTIONS) {
    const list = permissions[action];
    if (list.length === 0) continue;
    const types = list.includes("*") ? "everything" : list.join(", ");
    groups.set(types, [...(groups.get(types) ?? []), action]);
  }
  const join = (words: string[]) => words.join(", ").replace(/, ([^,]*)$/, " and $1");
  const parts = [...groups].map(([types, actions]) => `${join(actions)} ${types}`);
  if (permissions.record) parts.push("record history");
  if (permissions.admin) parts.push("approve devices");
  return parts.join("; ") || "nothing";
}
