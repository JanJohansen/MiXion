// The parts of the administration that can be tested without a browser.

import { ACTIONS, type Descriptor, isEqual, type Json, type Offer, type Permissions, type Port } from "@mixion/core";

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
  if (permissions.code && !permissions.admin) parts.push("write code for flows");
  if (permissions.admin) parts.push("approve devices and plugins");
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
  parts: ("server" | "web" | "operators")[];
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
  secrets: string[];
  /** The secrets that have been filled in. */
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

/** What must be sent to the Host. A setting that is edited to null is forgotten. */
export function changesOf(
  { values: before }: Pick<PluginSettings, "values">,
  edited: Record<string, Json | null>,
): { values: Record<string, Json>; clear: string[]; isChanged: boolean } {
  const values: Record<string, Json> = {};
  const clear: string[] = [];
  for (const [name, value] of Object.entries(edited)) {
    if (value === null) clear.push(name);
    else if (!isEqual(value, before[name])) values[name] = value;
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
