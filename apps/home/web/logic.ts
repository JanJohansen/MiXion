// The parts of the administration that can be tested without a browser.

import { ACTIONS, type Descriptor, isEqual, type Json, NOTHING, type Offer, type Permissions, type Port, PROFILES } from "@mixion/core";
import { newId } from "@mixion/ui/text";

export type Profile = keyof typeof PROFILES;

/** The profile with exactly these permissions. What it shares is its own business, such as a microphone. */
export function profileOf(permissions: Permissions): Profile | "" {
  const isSame = (profile: Permissions) => isEqual({ ...profile, share: [] }, { ...NOTHING, ...permissions, share: [] });
  return (Object.keys(PROFILES) as Profile[]).find((name) => isSame(PROFILES[name])) ?? "";
}

/** The permissions of a profile, and what the client shares already or wants to. */
export function withProfile(name: Profile, { share }: Permissions): Permissions {
  return { ...PROFILES[name], share: PROFILES[name].share.length > 0 ? PROFILES[name].share : share };
}

/** Such as "share Lamp; read and control everything". */
export function describePermissions(permissions: Permissions): string {
  const groups = new Map<string, string[]>();
  for (const action of ACTIONS) {
    const list = permissions[action] ?? []; // A hub from before has fewer.
    if (list.length === 0 || action === "act") continue;
    const types = list.includes("*") ? "everything" : list.join(", ");
    groups.set(types, [...(groups.get(types) ?? []), action]);
  }
  const join = (words: string[]) => words.join(", ").replace(/, ([^,]*)$/, " and $1");
  const parts = [...groups].map(([types, actions]) => `${join(actions)} ${types}`);
  const act = permissions.act ?? [];
  if (act.length > 0) parts.push(`act for others with ${act.includes("*") ? "everything" : act.join(", ")}`);
  if (permissions.record) parts.push("record history");
  if (permissions.code && !permissions.admin) parts.push("write code for flows");
  if (permissions.system && !permissions.admin) parts.push("let programs use files and commands");
  if (permissions.admin) parts.push("approve clients and plugins");
  return parts.join("; ") || "nothing";
}

/** What the Host tells about a plugin. */
export interface PluginAbout {
  title: string;
  description: string;
  version: string;
  author: string;
  license: string;
  homepage: string;
  repository: string;
  icon: string;
  isOwn: boolean;
  parts: ("server" | "web" | "operators" | "controls")[];
  asksFor: string[];
}
export interface PluginState {
  /**
   * "unconfigured" if settings are missing, "off" if an administrator has turned it off, and
   * "none" if it has no program.
   */
  program: "running" | "restarting" | "stopped" | "unapproved" | "unconfigured" | "off" | "none";
}
/** What its program must know. Only administrators can see this, and nobody can see the secrets. */
export interface PluginSettings {
  fields: Record<string, Port>;
  values: Record<string, Json>;
  /** Such as "token", or "servers.key" for a field that each entry has. */
  secrets: string[];
  /** The secrets that have been filled in, such as "token" and "servers.openrouter.key". */
  stored: string[];
  missing: string[];
  /** Whether the plugin can look for values by itself, and whether it does so now. */
  canDetect: boolean;
  isDetecting: boolean;
  /** What it found. A setting that it did not look for is not there. */
  choices: Record<string, Choice[]>;
  /** Why it could not look. */
  problem: string;
}
export interface Choice {
  value: Json;
  label: string;
  detail: string;
  warning: string;
}

/** Nothing to choose if the only one is used already. */
export function choicesFor({ choices }: Pick<PluginSettings, "choices">, name: string, current: Json | undefined): Choice[] {
  const found = Object.hasOwn(choices, name) ? choices[name]! : [];
  return found.length === 1 && isEqual(found[0]!.value, current) ? [] : found;
}

/** Things that each have a name of their own and some fields, such as servers. */
export type Entries = Record<string, Record<string, Json>>;

export const isEntries = (type: Port): boolean => type.type === "map" && type.items.type === "struct";

/** Entries that were found and are not there yet, one by one. */
export function entriesToAdd({ choices }: Pick<PluginSettings, "choices">, name: string, current: Entries) {
  return (Object.hasOwn(choices, name) ? choices[name]! : []).filter(
    ({ value }) => !Object.keys(value as Entries).some((entry) => Object.hasOwn(current, entry)),
  );
}

/** An entry that somebody adds gets its id from its name when it is saved. Until then, it has this. */
export function temporaryId(entries: Entries): string {
  let number = 1;
  while (Object.hasOwn(entries, `+${number}`)) number++;
  return `+${number}`;
}

function withIds(value: Json, before: Json | undefined): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  if (!Object.keys(value).some((id) => id[0] === "+")) return value;
  // Not one that was there before either, since the Host would think that it is the same, with its key.
  const taken = new Set([...Object.keys(value), ...Object.keys((before ?? {}) as Entries)]);
  return Object.fromEntries(
    Object.entries(value as Entries).map(([id, fields]) => {
      if (id[0] !== "+") return [id, fields];
      const better = newId(String(fields.name ?? ""), (other) => taken.has(other), "entry");
      taken.add(better);
      return [better, fields];
    }),
  );
}

/** What must be sent to the Host. A setting that is edited to null is forgotten. */
export function changesOf(
  { values: before }: Pick<PluginSettings, "values">,
  edited: Record<string, Json | null>,
): { values: Record<string, Json>; clear: string[]; isChanged: boolean } {
  const values: Record<string, Json> = {};
  const clear: string[] = [];
  for (const [name, value] of Object.entries(edited)) {
    if (value === null) clear.push(name);
    else if (!isEqual(value, before[name])) values[name] = withIds(value, before[name]);
  }
  return { values, clear, isChanged: clear.length > 0 || Object.keys(values).length > 0 };
}

/**
 * What a plugin has brought. The types of its nodes are named after it, such as "time.Delay",
 * and the flow server offers them. Its program has an identity of its own.
 */
export function contentsOf(
  id: string,
  plugins: Record<string, Pick<PluginAbout, "parts">>,
  all: { objects: readonly Descriptor[]; offers: readonly Offer[] },
): { nodes: Offer[]; offers: Offer[]; objects: Descriptor[] } {
  const isFromIt = (ref: string) => ref.startsWith(`plugin-${id}/`);
  const isNodeOf = (plugin: string, { type }: Offer) =>
    plugins[plugin]!.parts.includes("operators") && type.startsWith(`${plugin}.`);
  const isNode = (offer: Offer) => Object.keys(plugins).some((plugin) => isNodeOf(plugin, offer));
  return {
    nodes: all.offers.filter((offer) => isNodeOf(id, offer)),
    offers: all.offers.filter((offer) => isFromIt(offer.id) && !isNode(offer)),
    objects: all.objects.filter((object) => isFromIt(object.id) && !object.internal),
  };
}
