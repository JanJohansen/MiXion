// What flows can be made of, and how an agent finds it by words (DESIGN 11.10).

import type { CallPort, PortType, ResolvedType } from "@mixion/core";
import type { DefinitionOf, RemoteObject, ValueOf } from "@mixion/sdk";
import { type House, NEVER, typeText } from "./house";

/** How many are told with their ports, and how many only by their names. */
const MOST_DEVICES = 5;
const MOST_NODE_TYPES = 6;
const MOST_NAMES = 25;

type Maker = RemoteObject<DefinitionOf<"Flows@1">>;
type Offered = ValueOf<DefinitionOf<"Flows@1">["outs"]["nodeTypes"]>[number];

/** The node types that can be created now. The app Flows tells them, since a harness may not see all offers. */
export class Catalog {
  constructor(readonly house: House) {}

  /** What makes new flows. */
  async maker(): Promise<Maker> {
    const found = (await this.house.all()).find(({ descriptor }) => descriptor.lineage.includes("Flows@1") && descriptor.online);
    if (!found) throw new Error("The app Flows is not running");
    return found as unknown as Maker;
  }

  /** Only the newest version of each. */
  async list(): Promise<Offered[]> {
    const { outs } = await this.maker();
    const newest = new Map<string, Offered>();
    for (const offered of (await outs.nodeTypes.get()) ?? []) {
      const { name, version } = splitType(offered.type);
      const other = newest.get(name);
      if (!other || splitType(other.type).version < version) newest.set(name, offered);
    }
    return [...newest.values()];
  }
}

/** "time.Delay@2" is the second version of "time.Delay". */
export function splitType(type: string): { name: string; version: number } {
  const at = type.lastIndexOf("@");
  return at < 0 ? { name: type, version: 0 } : { name: type.slice(0, at), version: Number(type.slice(at + 1)) };
}

/** Nodes that work with audio are fine. Others with these tags could give an agent more than it has. */
export function canBeNode({ tags, lineage }: ResolvedType): boolean {
  if (tags.includes("system") || lineage.includes("Dashboard@1")) return false; // A page is not made in a flow.
  return tags.includes("audio") || !tags.some((tag) => NEVER.includes(tag));
}

interface Around {
  house: House;
  catalog: Catalog;
  /** The objects that the agent may know about. */
  seen: readonly { object: RemoteObject; canChange: boolean }[];
}

export async function findNodes(words: string, { house, catalog, seen }: Around): Promise<string> {
  const described = (await catalog.list()).map(async (offered) => ({ offered, type: await house.describe(offered.type) }));
  const nodeTypes = (await Promise.all(described)).filter(({ type }) => canBeNode(type));
  const wanted = wordsOf(words);
  if (wanted.length === 0) {
    const byCategory: Record<string, string[]> = {};
    for (const { offered, type } of nodeTypes) (byCategory[offered.category || "Other"] ??= []).push(`${type.id}: ${type.description}`);
    return JSON.stringify({ nodeTypes: byCategory, devices: "Give words to find devices, such as the name of a room" });
  }
  const devices = await Promise.all(seen.map(async (item) => ({ ...item, type: await house.describe(item.object.type) })));
  const foundDevices = best(devices, wanted, ({ object: { descriptor }, type }) => [
    [descriptor.name, ...Object.values(descriptor.labels)].join(" "),
    [descriptor.id, ...type.lineage, descriptor.description, type.description].join(" "),
    portWords(type),
  ]);
  const foundNodeTypes = best(nodeTypes, wanted, ({ offered, type }) => [
    `${offered.label} ${type.name}`,
    `${type.description} ${offered.category}`,
    portWords(type),
  ]);
  if (foundDevices.length + foundNodeTypes.length === 0) return "Nothing was found. Try other words, or none to see all node types.";
  const more = [
    ...foundDevices.slice(MOST_DEVICES, MOST_DEVICES + MOST_NAMES).map(({ object }) => `${object.descriptor.name} (${object.id})`),
    ...foundNodeTypes.slice(MOST_NODE_TYPES, MOST_NODE_TYPES + MOST_NAMES).map(({ type }) => type.id),
  ];
  return JSON.stringify({
    devices: foundDevices.slice(0, MOST_DEVICES).map(({ object: { descriptor }, canChange, type }) => ({
      object: descriptor.id,
      name: descriptor.name,
      ...(descriptor.description && { about: descriptor.description }),
      ...(Object.keys(descriptor.labels).length > 0 && { labels: descriptor.labels }),
      ...(!descriptor.online && { isOffline: true }),
      ...portsText(type, canChange),
      ...(!canChange && { note: "You may only read it, so nothing can be linked to it" }),
    })),
    nodeTypes: foundNodeTypes.slice(0, MOST_NODE_TYPES).map(({ offered, type }) => ({
      create: type.id,
      name: offered.label,
      about: type.description,
      ...portsText(type, true),
    })),
    ...(more.length > 0 && { more }),
  });
}

/** Words that say nothing about what is looked for. */
const COMMON = new Set(["the", "and", "for", "with", "that", "when", "node", "nodes", "device", "flow", "some", "from", "into"]);
const wordsOf = (text: string) =>
  [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].filter((word) => word.length > 1 && !COMMON.has(word));

/** What a word is worth in the first text of an item, the second, and so on. */
const WORTH = [5, 2, 1];

/** Those that fit the words best come first, and those that hardly fit are left out. */
function best<T>(items: readonly T[], words: readonly string[], textsOf: (item: T) => string[]): T[] {
  const scored = items.map((item) => {
    const texts = textsOf(item).map((text) => text.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase());
    const scores = words.map((word) => {
      // "lamps" and "delays" should find a lamp and a delay.
      const stem = word.length > 3 ? word.replace(/s$/, "") : word;
      const at = texts.findIndex((text) => text.includes(stem));
      return at < 0 ? 0 : WORTH[at]!;
    });
    return { item, score: scores.reduce((sum, score) => sum + score, 0) };
  });
  const highest = Math.max(0, ...scored.map(({ score }) => score));
  const isGood = ({ score }: { score: number }) => score > 0 && score >= highest / 4;
  return scored.filter(isGood).sort((a, b) => b.score - a.score).map(({ item }) => item);
}

const portWords = (type: ResolvedType) =>
  [type.ins, type.outs, type.events, type.calls, type.callers]
    .flatMap((ports) => Object.entries(ports).map(([name, { label = "", description = "" }]) => `${name} ${label} ${description}`))
    .join(" ");

/** The ports as short texts, such as { "seconds": "number, 60 if not set. How long it waits" }. */
export function portsText(type: ResolvedType, canChange: boolean): object {
  const about = (first: string, { description }: { description?: string }) => [first, description].filter(Boolean).join(". ");
  const values = (ports: ResolvedType["ins"]) =>
    Object.fromEntries(
      Object.entries(ports).map(([name, port]) => {
        const start = port.default === undefined ? "" : `, ${JSON.stringify(port.default)} if not set`;
        const { description: _, ...plain } = port;
        const many = port.multi ? ", from any number of links" : "";
        return [name, about(typeText(plain as PortType) + start + many, port)];
      }),
    );
  const listOf = (fields: Record<string, PortType> = {}) => {
    const list = Object.entries(fields).map(([field, type]) => `${field}: ${typeText(type)}`).join(", ");
    return list && `{ ${list} }`;
  };
  const eventsOf = (ports: ResolvedType["events"]) =>
    Object.fromEntries(Object.entries(ports).map(([name, port]) => [name, about(listOf(port.data) || "no values", port)]));
  /** Both calls and call outputs. */
  const callsOf = (ports: Record<string, Pick<CallPort, "args" | "result" | "seconds" | "description">>) =>
    Object.fromEntries(
      Object.entries(ports).map(([name, port]) => {
        const result = listOf(port.result);
        const first = (listOf(port.args) || "no values") + (result && `, returns ${result}`) + (port.seconds ? `, within ${port.seconds} seconds` : "");
        return [name, about(first, port)];
      }),
    );
  const parts = {
    outs: values(type.outs),
    events: eventsOf(type.events),
    callers: callsOf(type.callers),
    ...(canChange && { ins: values(type.ins), calls: callsOf(type.calls) }),
  };
  return Object.fromEntries(Object.entries(parts).filter(([, ports]) => Object.keys(ports).length > 0));
}
