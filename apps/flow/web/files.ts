// Flows in files, which can be moved to another hub (DESIGN 11.3). Anybody can have made the file,
// so nothing in it is trusted: the hub checks the draft, and somebody must accept the code.

import { isEqual, isPlainObject, type Json } from "@mixion/core";
import { checkFlow, type FlowContent, splitEnd, type Surroundings } from "../shared/flow";

export type CodeKind = "function" | "script";

export interface CodeContent {
  ins: Record<string, Json>;
  outs: Record<string, Json>;
  events: Record<string, Json>;
  calls: Record<string, Json>;
  callers: Record<string, Json>;
  code: string;
  /** The name of an icon, if it has one of its own. */
  icon?: string;
}

export interface FilePlugin {
  title: string;
  /** Where to get it, or empty if nobody knows. */
  repository: string;
  /** The types of its nodes that the flow has. */
  types: string[];
}

export interface FlowFile {
  name: string;
  draft: FlowContent;
  /** What the devices in the flow are called, by their ids. */
  devices: Record<string, { name: string; type: string }>;
  plugins: FilePlugin[];
  /** By type, such as "function.Average@2". Empty if it was left out. */
  code: Record<string, CodeContent>;
}

const FILE_VERSION = 3;
const CODE_TYPE = /^(function|script)\.([A-Za-z][\w-]*)@(\d+)$/;

/** "function.Average@2" is the function Average. Null for all other types. */
export function codeType(type: string): { kind: CodeKind; name: string; version: number } | null {
  const [, kind, name = "", version] = CODE_TYPE.exec(type) ?? [];
  return kind ? { kind: kind as CodeKind, name, version: Number(version) } : null;
}

const typesIn = ({ nodes = {} }: FlowContent) => [
  ...new Set(Object.values(nodes).flatMap(({ create }) => (create ? [create] : []))),
];
export const codeTypesIn = (flow: FlowContent): string[] => typesIn(flow).filter((type) => codeType(type));
export const devicesIn = ({ nodes = {} }: FlowContent): string[] => [
  ...new Set(Object.values(nodes).flatMap(({ object }) => (object ? [object] : []))),
];

export function contentOf({ ins, outs, events = {}, calls = {}, callers = {}, code, icon }: Partial<CodeContent>): CodeContent {
  const hasIcon = typeof icon === "string" && /^[a-z][a-z0-9-]*$/.test(icon);
  return { ins: ins ?? {}, outs: outs ?? {}, events, calls, callers, code: code ?? "", ...(hasIcon && { icon }) };
}

// --- The file ---

/** `plugins` are those that the flow may need, by id, as the Host describes them. */
export function pluginsFor(
  flow: FlowContent,
  plugins: Record<string, { title: string; repository: string; isOwn: boolean; parts: readonly string[] }>,
): FilePlugin[] {
  return Object.entries(plugins).flatMap(([id, { title, repository, isOwn, parts }]) => {
    // The types of a plugin's nodes are named after it.
    const types = typesIn(flow).filter((type) => type.startsWith(`${id}.`));
    return isOwn || !parts.includes("nodeTypes") || types.length === 0 ? [] : [{ title, repository, types }];
  });
}

export function writeFlowFile({ name, draft, devices, plugins, code }: FlowFile): string {
  return `${JSON.stringify({ mixion: "flow", version: FILE_VERSION, name, draft, devices, plugins, code }, null, 2)}\n`;
}

export function readFlowFile(text: string): FlowFile {
  let file: unknown = null;
  try {
    file = JSON.parse(text);
  } catch {
    // It is something else.
  }
  if (!isPlainObject(file) || file.mixion !== "flow" || !isPlainObject(file.draft)) {
    throw new Error("This file does not contain a flow");
  }
  if (Number(file.version) < FILE_VERSION) {
    throw new Error("This file was made by an earlier version of MiXion, with other names. Run: bun mixion convert <file>");
  }
  if (file.version !== FILE_VERSION) throw new Error("This file was made by a newer version of MiXion");
  const { name, draft, devices = {}, plugins = [], code = {} } = file;
  const isCode = (type: string, content: unknown) =>
    codeType(type) && isPlainObject(content) && typeof content.code === "string" &&
    ["ins", "outs", "events", "calls", "callers"].every((ports) => isPlainObject(content[ports] ?? {}));
  const isDevice = (device: unknown) =>
    isPlainObject(device) && typeof device.name === "string" && typeof device.type === "string";
  const isPlugin = (plugin: unknown) =>
    isPlainObject(plugin) && typeof plugin.title === "string" && isTextList(plugin.types);
  const isValid =
    ["nodes", "links", "layout"].every((part) => {
      const items = (draft as Record<string, unknown>)[part] ?? {};
      return isPlainObject(items) && (part === "layout" || Object.values(items).every(isPlainObject));
    }) &&
    isPlainObject(devices) && Object.values(devices).every(isDevice) &&
    Array.isArray(plugins) && plugins.every(isPlugin) &&
    isPlainObject(code) && Object.entries(code).every(([type, content]) => isCode(type, content));
  if (!isValid) throw new Error("This file is damaged");
  return {
    name: String(name || "Flow").slice(0, 100),
    draft: draft as FlowContent,
    devices: devices as FlowFile["devices"],
    plugins: (plugins as unknown as FilePlugin[]).map(({ title, repository, types }) => ({
      title,
      types,
      // It is shown as a link and as a part of a command.
      repository: /^https?:\/\/[\w./~%@:-]+$/.test(repository) ? repository : "",
    })),
    code: Object.fromEntries(
      Object.entries(code as Record<string, CodeContent>).map(([type, content]) => [type, contentOf(content)]),
    ),
  };
}

const isTextList = (list: unknown) => Array.isArray(list) && list.every((item) => typeof item === "string");

// --- Code ---

/** The functions and scripts that this hub has, with all versions that are left. */
export type KnownCode = { kind: CodeKind; name: string; versions: Record<string, CodeContent> }[];

/** One function or script in a file. */
export interface CodePlan {
  kind: CodeKind;
  name: string;
  /** In the order in which they were made. `same` is a type on this hub with the same code. */
  versions: { type: string; content: CodeContent; same?: string | undefined }[];
  /** "new" if the name is free, and "taken" if this hub has something else with it. */
  state: "same" | "new" | "taken";
  /** What to call it instead. */
  freeName: string;
  /** Whether it could be a new version of what this hub has. */
  canExtend: boolean;
}

const allowedName = (name: string) =>
  name.replace(/[^A-Za-z0-9]/g, "").replace(/^./, (first) => first.toUpperCase());

export function planCode(code: FlowFile["code"], known: KnownCode): CodePlan[] {
  const isSameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const all = Object.entries(code)
    .map(([type, content]) => ({ type, content, ...codeType(type)! }))
    .sort((a, b) => a.version - b.version);
  // Older versions of MiXion allowed other names. They can only be used where they are already.
  const nameOf = ({ kind, name }: { kind: CodeKind; name: string }) =>
    known.some((own) => own.kind === kind && own.name === name)
      ? name
      : allowedName(name);
  const used = [...known, ...all.map((item) => ({ name: nameOf(item) }))].map(({ name }) => name);
  const plans = new Map<string, CodePlan>();
  for (const { type, kind, name: given, content } of all) {
    const key = `${kind}.${given}`;
    let plan = plans.get(key);
    if (!plan) {
      const name = nameOf({ kind, name: given });
      const base = allowedName(name);
      let number = 2;
      while (used.some((other) => isSameName(other, `${base}${number}`))) number++;
      const freeName = `${base}${number}`;
      used.push(freeName);
      const isTaken = [...known, ...plans.values()].some((other) => isSameName(other.name, name));
      const canExtend = known.some((own) => own.kind === kind && own.name === name);
      plan = { kind, name, versions: [], state: isTaken ? "taken" : "new", freeName, canExtend };
      plans.set(key, plan);
    }
    plan.versions.push({ type, content, same: findSame(kind, plan.name, content, known) });
  }
  return [...plans.values()].map((plan) =>
    plan.versions.every(({ same }) => same) ? { ...plan, state: "same" } : plan,
  );
}

/** It can have got another name when the same file was imported before, or another icon since. */
const withoutIcon = (content: CodeContent): CodeContent => contentOf({ ...content, icon: "" });
function findSame(kind: CodeKind, name: string, content: CodeContent, known: KnownCode): string | undefined {
  for (const own of known) {
    const isPossible = own.kind === kind && own.name.startsWith(name) && /^\d*$/.test(own.name.slice(name.length));
    const found = isPossible && Object.entries(own.versions).find(([, other]) => isEqual(withoutIcon(other), withoutIcon(content)));
    if (found) return `${kind}.${own.name}@${found[0]}`;
  }
  return undefined;
}

/** Gives the nodes other types and devices, by what they have now. What is not mentioned is kept. */
export function replaceInFlow(
  flow: FlowContent,
  types: ReadonlyMap<string, string>,
  devices: ReadonlyMap<string, string>,
): FlowContent {
  const nodes = Object.entries(flow.nodes ?? {}).map(([id, node]) => {
    const { create, object } = node;
    if (create) return [id, { ...node, create: types.get(create) ?? create }];
    return [id, object ? { ...node, object: devices.get(object) ?? object } : node];
  });
  return { ...flow, nodes: Object.fromEntries(nodes) };
}

// --- Devices ---

/** True if the device can do everything that the links in the flow need from the other one. */
export function fits(flow: FlowContent, device: string, replacement: string, around: Surroundings): boolean {
  const changed = replaceInFlow(flow, new Map(), new Map([[device, replacement]]));
  const nodes = Object.keys(changed.nodes ?? {}).filter((id) => changed.nodes![id]!.object === replacement);
  const links = Object.entries(changed.links ?? {}).filter(([, { from, to }]) =>
    [from, to].some((end) => nodes.includes(splitEnd(end).node)),
  );
  const problems = checkFlow(changed, around);
  return around.typeOfObject(replacement) !== undefined && links.every(([id]) => !problems[`links.${id}`]);
}

/** The types that nobody offers here, and that the file has no code for. */
export function missingTypes({ draft, code }: FlowFile, around: Surroundings): string[] {
  return typesIn(draft).filter((type) => !code[type] && !around.isOffered(type));
}
