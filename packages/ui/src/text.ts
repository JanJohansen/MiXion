// Texts and first values that are worked out from types.

import { type CallPort, type Field, isStream, isVariable, type Json, type PortType, type ResolvedType } from "@mixion/core";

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

export const describeFields = (fields: Record<string, Field>): string =>
  Object.keys(fields).length > 0 ? describeType({ type: "struct", fields }) : "nothing";

/** What a call or a call output sends and gets, such as "{ text: string } → nothing". */
export const describeCall = ({ args, result }: Pick<CallPort, "args" | "result">): string =>
  `${describeFields(args)} → ${describeFields(result)}`;

/** The type of what an input, output or event gives. Nothing for calls and call outputs, and for ports that are not there. */
export function portTypeOf(type: ResolvedType, port: string): PortType | undefined {
  const at = port.indexOf(".");
  const [kind, name] = [port.slice(0, at), port.slice(at + 1)];
  if (kind === "ins" || kind === "outs") return type[kind][name];
  const event = kind === "events" ? type.events[name] : undefined;
  return event && { type: "struct", fields: event.data ?? {} };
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

/** What came through a stream in some time, such as "50 a second, 96 kB/s". */
export function describeRate(frames: number, bytes: number, ms: number): string {
  if (frames === 0) return "nothing comes";
  const perSecond = (count: number) => formatNumber(Math.round((count * 10_000) / ms) / 10);
  return `${perSecond(frames)} a second, ${perSecond(bytes / 1000)} kB/s`;
}

/** 0 stands for a time that is not there, such as when a timer ends that does not run. */
export function formatTime(time: number): string {
  if (time === 0) return "–";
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

/** Groups objects by the client that owns them, which is the first part of their id. */
export function groupByClient<T extends { descriptor: { id: string; name: string } }>(items: T[]) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const client = item.descriptor.id.split("/", 1)[0]!;
    groups.set(client, [...(groups.get(client) ?? []), item]);
  }
  const byName = (a: T, b: T) => a.descriptor.name.localeCompare(b.descriptor.name);
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([client, members]) => ({ client, items: members.sort(byName) }));
}

export function matchesText(search: string, ...texts: (string | undefined)[]): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const all = texts.join(" ").toLowerCase();
  return words.every((word) => all.includes(word));
}

/** A value in a few characters, for where there is little room. */
export function shortText(type: PortType | undefined, value: Json | undefined): string {
  if (type && isStream(type)) return type.type;
  if (value === null || value === undefined) return "–";
  if (typeof value === "boolean") return value ? "on" : "off";
  if (type?.type === "time" && typeof value === "number") return formatTime(value);
  if (typeof value === "number") {
    const unit = type && "unit" in type && type.unit ? ` ${type.unit}` : "";
    return formatNumber(value) + unit;
  }
  const count = Array.isArray(value) ? value.length : type?.type === "map" ? Object.keys(value).length : null;
  if (count !== null) return count === 1 ? "1 entry" : `${count} entries`;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 18 ? `${text.slice(0, 17)}…` : text;
}

/** "Hall lamp 2" becomes "hallLamp2", and something else if that is taken. */
export function newId(name: string, isTaken: (id: string) => boolean, fallback = "node"): string {
  const words = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").match(/[A-Za-z0-9]+/g) ?? [];
  const first = words[0] ?? fallback;
  const rest = words.slice(1).map((word) => word[0]!.toUpperCase() + word.slice(1));
  const id = [first[0]!.toLowerCase() + first.slice(1), ...rest].join("").slice(0, 40);
  if (!isTaken(id)) return id;
  for (let number = 2; ; number++) if (!isTaken(`${id}${number}`)) return `${id}${number}`;
}
