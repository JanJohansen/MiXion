// Gives everything that MiXion has stored the names of version 7. The terms were renamed in version 6, and a
// session was divided into a session and a harness in version 7 (docs/REFACTORING.md, steps 2 and 5):
//
//   bun mixion convert                   makes a backup, and converts the data folder
//   bun mixion convert --try <backup>    only tells what would happen to the data in a backup
//   bun mixion convert <file.json>       converts a file with a flow
//
// It works on the stored JSON, since it may not know the code of a plugin. A port is renamed by the type
// of its object, and never by its name alone: `problem` of a type from somebody else stays as it is.
//
// Data from version 5 and from version 6 is converted in the same way, since no name from before has got
// another meaning in version 6. Only `Session` has one in version 7: what it was is now a harness, and the old
// sessions are left out. The backup still has them.

import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { isPlainObject } from "@mixion/core";
import { backUp, copyStored, dataIn, refuseIfRunning, replaceData } from "./backup";

type Json = any;
type Map = Record<string, string>;

const HUB_VERSION = 7;
const RECORDER_VERSION = 3;
const FLOW_FILE_VERSION = 3;
/** The hub had this version when the terms were renamed. Files with flows and the Recorder had version 2. */
const RENAMED_IN = 6;

/** Types, without their versions, which are the same. */
const TYPES: Map = {
  Devices: "Clients",
  OutsideAgent: "McpClient",
  SpeechModel: "AudioModel",
  SoundCleaner: "NoiseSuppressionModel",
  "video.Screen": "video.VideoPlayer",
  // What people and nodes sent messages to is a harness now.
  Session: "Harness",
  "basic.Session": "basic.Harness",
  "pi.Session": "pi.Harness",
};
/** What a session was, and the program that ran sessions, which a harness type has replaced. */
const isGone = (lineage: string[]) => lineage.some((type) => ["Session@1", "Harness@1"].includes(type));
const OBJECTS: Map = { "hub/devices": "hub/clients" };

/** Ports, by the new name of the type that has them. The types that extend it have them too. */
const PORTS: Record<string, Map> = {
  Clients: { "outs.devices": "outs.clients" },
  Flow: { "outs.problems": "outs.errors" },
  Flows: { "outs.kinds": "outs.nodeTypes" },
  ModelProvider: { "outs.problem": "outs.error" },
  AudioModel: { "outs.state": "outs.status", "outs.problem": "outs.error" },
  SpeechToText: { "outs.state": "outs.status", "outs.problem": "outs.error", "events.began": "events.speechStarted", "events.heard": "events.transcribed" },
  TextToSpeech: { "outs.state": "outs.status", "outs.problem": "outs.error" },
  Agent: { "ins.model": "ins.languageModel", "ins.tools": "ins.accessRules", "ins.harness": "ins.harnessType" },
  McpClient: { "ins.tools": "ins.accessRules", "outs.uses": "outs.toolCalls" },
  Harness: { "outs.state": "outs.status", "outs.problem": "outs.error" },
  Skill: { "outs.problem": "outs.error" },
  AskAgent: { "outs.problem": "outs.error" },
  "cameras.Camera": { "outs.problem": "outs.error" },
  "homeassistant.Camera": { "outs.problem": "outs.error" },
  "homeassistant.Connection": { "outs.problem": "outs.error" },
};
/** What a session had, and a harness does not. */
const LOST = new Set([
  ...["ins.keep", "ins.startedBy", "ins.thinking", "ins.readAloud"],
  ...["outs.messages", "outs.uses", "outs.queuedPictures", "outs.definition", "outs.outdated", "outs.lastUsed", "outs.usage"],
  ...["events.piece", "calls.picture", "calls.update", "calls.rename"],
]);
const RENAMED = new Set(Object.values(PORTS).flatMap((ports) => Object.keys(ports)));

/** The values of a status, by the type and the old name of the port. */
const STATUSES: Record<string, Record<string, Map>> = {
  AudioModel: { "outs.state": { failed: "error" } },
  Flow: { "outs.status": { problem: "error" } },
  "seppia.Server": { "outs.status": { failed: "error" } },
  Harness: { "outs.state": { failed: "error" } },
};

const renameKeys = (value: Json, names: Map): Json =>
  isPlainObject(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [names[key] ?? key, item])) : value;
const eachOf = (value: Json, change: (item: Json) => Json): Json => {
  if (Array.isArray(value)) return value.map(change);
  return isPlainObject(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, change(item)])) : value;
};
const byClient = (value: Json) => renameKeys(value, { device: "client" });
const withError = (value: Json) => renameKeys(value, { problem: "error" });
/** "plugin-pi/harness" and "plugin-pi" were the program, and its harness type is "pi.Harness". */
const harnessType = (program: Json) => (typeof program === "string" ? program.replace(/^plugin-([^/]+)(\/harness)?$/, "$1.Harness") : program);
const withStatus = (value: Json) => {
  const renamed = renameKeys(value, { state: "status" });
  return renamed?.status === "failed" ? { ...renamed, status: "error" } : renamed;
};
const withHarnessType = (select: Json) => {
  if (!isPlainObject(select) || !("harness" in select)) return select;
  const { harness, ...rest } = select as Json;
  return { ...rest, harnessType: harnessType(harness) };
};

/** Fields inside the value of a port, by the type and the old name of the port. */
const FIELDS: Record<string, Record<string, (value: Json) => Json>> = {
  Flow: { "outs.deployedBy": byClient },
  Agent: { "ins.harness": harnessType },
  McpClient: { "outs.uses": (calls) => eachOf(calls, withStatus) },
  SessionManager: { "ins.rules": (rules) => eachOf(rules, (rule) => (rule?.select ? { ...rule, select: withHarnessType(rule.select) } : rule)) },
  AskAgent: { "outs.queued": (queued) => eachOf(queued, byClient) },
  Plugins: { "outs.settings": (settings) => eachOf(settings, withError) },
  Recorder: { "outs.rules": (rules) => eachOf(rules, (rule) => withError({ ...rule, createdBy: byClient(rule.createdBy) })) },
  Tool: { "events.finished": withError },
};

/** Parents of types whose definitions the hub has not saved. */
const PARENTS: Record<string, string[]> = {
  SpeechToTextModel: ["AudioModel"],
  TextToSpeechModel: ["AudioModel"],
  NoiseSuppressionModel: ["AudioModel"],
  "seppia.Server": ["ModelProvider"],
  "ai.Tool": ["Tool"],
  "basic.Harness": ["Harness"],
  "pi.Harness": ["Harness"],
};
/** What a type extends now, and did not before. */
const NEW_PARENTS: Record<string, string[]> = {
  "cameras.Camera": ["VideoSource", "AudioSource"],
  "homeassistant.Camera": ["VideoSource"],
};
/** Plugins that need permission to share the parents of their types. */
const NEW_SHARES: Record<string, string[]> = { cameras: NEW_PARENTS["cameras.Camera"]!, homeassistant: NEW_PARENTS["homeassistant.Camera"]! };

/** What the plugins ask for since a harness and its session are two objects, by plugin and permission. */
const FOR_HARNESSES: Record<string, Partial<Record<string, string[]>>> = {
  basic: { read: ["Session", "SessionManager"], use: ["SessionManager"] },
  pi: { use: ["SessionManager"] },
  chat: { share: ["Session"], use: ["Harness", "Session"], create: ["Harness"], act: ["Harness"] },
};

/** The type of an object that the hub has not saved, as a camera that only a flow uses. */
const typeById = (id: string): string | undefined => {
  if (id === "hub/devices") return "Devices@1";
  if (id.startsWith("plugin-cameras/")) return "cameras.Camera@1";
  if (id.startsWith("plugin-homeassistant/camera.")) return "homeassistant.Camera@1";
  // Nothing else in Home Assistant has a port that was renamed, and neither have shared values.
  return /^plugin-(homeassistant|flow)\//.test(id) ? "" : undefined;
};

/** "SpeechModel@1" becomes "AudioModel@1". A name without a version stays without one. */
function newType(type: string): string {
  const [name = "", version] = type.split("@");
  const renamed = Object.hasOwn(TYPES, name) ? TYPES[name]! : name;
  return version === undefined ? renamed : `${renamed}@${version}`;
}
const nameOf = (type: string) => newType(type).split("@")[0]!;

/** What a value of these types can contain: ports, types and objects that are named somewhere inside. */
const WITH_REFERENCES = ["Agent", "McpClient", "Dashboard", "Recorder", "SessionManager", "Scenes", "Functions", "AskAgent"];

class Converter {
  readonly notes = new Set<string>();
  /** `isFirst` is true for data from before the terms were renamed. */
  constructor(public isFirst = true) {}
  /** The names of a type and its ancestors, by its id. */
  readonly #lineages = new Map<string, string[]>();
  /** The type of each object. */
  readonly objects = new Map<string, string>();

  addType(id: string, parents: string[]): void {
    this.#lineages.set(newType(id), parents);
  }

  addObject({ id, type, lineage }: Json): void {
    this.objects.set(id, type);
    this.#lineages.set(newType(type), (lineage as string[]).slice(1));
  }

  lineage(type: string): string[] {
    const found = new Set<string>();
    const add = (id: string) => {
      const name = nameOf(id);
      if (found.has(name)) return;
      found.add(name);
      for (const parent of [...(this.#lineages.get(newType(id)) ?? []), ...(PARENTS[name] ?? [])]) add(parent);
    };
    add(type);
    return [...found];
  }

  typeOf(object: string): string | undefined {
    return this.objects.get(object) ?? typeById(object);
  }

  #find<T>(table: Record<string, Record<string, T>>, type: string, port: string): T | undefined {
    return this.lineage(type)
      .map((name) => table[name]?.[port])
      .find((found) => found !== undefined);
  }

  port(type: string, port: string): string {
    return this.#find(PORTS, type, port) ?? port;
  }

  statuses(type: string, port: string): Map | undefined {
    // Data from version 6 has the new values already, unless the port is renamed now.
    if (!this.isFirst && this.port(type, port) === port) return undefined;
    return this.#find(STATUSES, type, port);
  }

  changesValues(type: string, port: string): boolean {
    return Boolean(this.statuses(type, port) ?? this.#find(FIELDS, type, port));
  }

  /** A port of an object. If nobody knows its type, a port that can have been renamed is told about. */
  portOf(object: string, port: string, place: string): string {
    const type = this.typeOf(object);
    if (type !== undefined) {
      this.#tellIfLost(type, port, `${place} uses ${object}#${port}`);
      return this.port(type, port);
    }
    if (RENAMED.has(port)) {
      this.notes.add(
        `${place} uses ${object}#${port}. The port was left as it is, since MiXion does not know the type of ${object}. If it belongs to MiXion, choose the port again.`,
      );
    }
    return port;
  }

  #tellIfLost(type: string, port: string, what: string): void {
    if (LOST.has(port) && this.lineage(type).includes("Harness")) {
      this.notes.add(`${what}. A harness has no such port, since it belongs to the session or its log now. Remove it there, or choose another port.`);
    }
  }

  /** "audio/ear#events.heard" */
  reference(text: string, place: string): string {
    const at = text.indexOf("#");
    const [object, port] = [text.slice(0, at), text.slice(at + 1)];
    return `${OBJECTS[object] ?? object}#${this.portOf(object, port, place)}`;
  }

  /** The value that a port of a type has, or that was recorded. `place` tells a person where it is. */
  value(type: string, port: string, value: Json, place: string): Json {
    const statuses = this.statuses(type, port);
    if (statuses && typeof value === "string") return statuses[value] ?? value;
    if (this.lineage(type).includes("Flow") && ["ins.draft", "outs.active"].includes(port)) return this.flow(value, `The flow ${place}`);
    const change = this.#find(FIELDS, type, port);
    const changed = change && value ? change(value) : value;
    return this.lineage(type).some((name) => WITH_REFERENCES.includes(name)) ? this.#inside(changed, place) : changed;
  }

  /** Finds what names a port, a type or an object, however deep it is. Other texts are left alone. */
  #inside(value: Json, place: string): Json {
    if (typeof value === "string") {
      if (/^[^\s#]+\/[^\s#]+#(ins|outs|events|calls)\.\w+$/.test(value)) return this.reference(value, place);
      return OBJECTS[value] ?? value;
    }
    if (Array.isArray(value)) return value.map((item) => this.#inside(item, place));
    if (!isPlainObject(value)) return value;
    const { object, type, port } = value as Json;
    const changed = Object.fromEntries(
      Object.entries(value).map(([key, item]) => {
        // What a group has saved: the inputs of each member, by its id.
        if (key.includes("/") && this.objects.has(key) && isPlainObject(item)) {
          return [OBJECTS[key] ?? key, Object.fromEntries(Object.entries(item).map(([name, saved]) => [this.port(this.typeOf(key)!, `ins.${name}`).slice(4), saved]))];
        }
        if ((key === "type" || key === "of") && typeof item === "string") return [key, newType(item)];
        return [OBJECTS[key] ?? key, this.#inside(item, place)];
      }),
    );
    if (typeof port !== "string" || !/^(ins|outs|events|calls)\./.test(port)) return changed;
    if (typeof object === "string" && object) return { ...changed, port: this.portOf(object, port, place) };
    return typeof type === "string" && type ? { ...changed, port: this.port(type, port) } : changed;
  }

  flow(flow: Json, place: string): Json {
    if (!isPlainObject(flow)) return flow;
    const nodes = (flow.nodes ?? {}) as Record<string, Json>;
    const links = (flow.links ?? {}) as Record<string, Json>;
    const typeOf = (node: string) => (nodes[node]?.object ? this.typeOf(nodes[node].object) : (nodes[node]?.create as string | undefined));
    const split = (end: string) => [end.slice(0, end.indexOf(".")), end.slice(end.indexOf(".") + 1)] as const;
    /** "ear.heard" does not tell whether it is an output or an event. */
    const newEnd = (end: string, kinds: string[]) => {
      const [node, name] = split(end);
      const type = typeOf(node);
      if (type === undefined) {
        const port = kinds.map((kind) => `${kind}.${name}`).find((one) => RENAMED.has(one));
        if (port && nodes[node]) this.portOf(nodes[node].object ?? node, port, place);
        return end;
      }
      for (const kind of kinds) this.#tellIfLost(type, `${kind}.${name}`, `${place} has a link with ${end}`);
      const renamed = kinds.map((kind) => [`${kind}.${name}`, this.port(type, `${kind}.${name}`)]).find(([before, after]) => before !== after);
      return renamed ? `${node}.${renamed[1]!.slice(renamed[1]!.indexOf(".") + 1)}` : end;
    };

    const newNodes = Object.fromEntries(
      Object.entries(nodes).map(([id, node]) => {
        const type = typeOf(id) ?? "";
        const input = (name: string) => this.port(type, `ins.${name}`).slice(4);
        const isLost = (port: string) => this.lineage(type).includes("Harness") && LOST.has(port);
        /** `shown` has the short names of settings, and the full names of other ports. */
        const fullName = (name: string) => (name.includes(".") ? name : `ins.${name}`);
        const set = Object.entries((node.ins ?? {}) as Record<string, Json>);
        const lost = set.filter(([name]) => isLost(`ins.${name}`)).map(([name]) => name);
        if (lost.length > 0) this.notes.add(`${place} had a session as the node ${id}, with a value for ${lost.join(" and ")}. A harness has no such input, so the value was left out. Set it on the agent or on the session.`);
        const changed = {
          ...node,
          ...(node.object && { object: OBJECTS[node.object] ?? node.object }),
          ...(node.create && { create: newType(node.create) }),
          ...(node.ins && { ins: Object.fromEntries(set.filter(([name]) => !lost.includes(name)).map(([name, value]) => [input(name), this.value(type, `ins.${name}`, value, place)])) }),
          ...(node.shown && {
            shown: node.shown
              .filter((name: string) => !isLost(fullName(name)))
              .map((name: string) => (name.includes(".") ? this.port(type, name) : input(name))),
          }),
        };
        // An empty list is never stored.
        if (changed.shown?.length === 0) delete changed.shown;
        return [id, changed];
      }),
    );
    const newLinks = Object.fromEntries(
      Object.entries(links).map(([id, link]) => {
        const [from, to] = [newEnd(link.from, ["outs", "events"]), newEnd(link.to, ["ins", "calls"])];
        const [source, output] = split(link.from);
        const statuses = this.statuses(typeOf(source) ?? "", `outs.${output}`);
        if (statuses) this.#compare(newNodes, link.to, { from, to, statuses, place });
        return [id, { ...link, from, to }];
      }),
    );
    return { ...flow, ...(flow.nodes !== undefined && { nodes: newNodes }), ...(flow.links !== undefined && { links: newLinks }) };
  }

  /** A status goes to a node. Equals compares it with a constant, and what other nodes do is not known. */
  #compare(nodes: Record<string, Json>, to: string, about: { from: string; to: string; statuses: Map; place: string }): void {
    const [id, input] = [to.slice(0, to.indexOf(".")), to.slice(to.indexOf(".") + 1)];
    const node = nodes[id];
    const type = nameOf(node?.create ?? "");
    if (["logic.Log", "logic.Show"].includes(type)) return;
    const other = input === "a" ? "b" : "a";
    if (type === "logic.Equals") {
      const constant = node.ins?.[other];
      if (constant === undefined) return;
      node.ins = { ...node.ins, [other]: about.statuses[constant] ?? constant };
      return;
    }
    const [[before, after]] = Object.entries(about.statuses) as [[string, string]];
    this.notes.add(`${about.place} has a link from ${about.from} to ${about.to}. The status "${before}" is now "${after}", so check what ${id} does with it.`);
  }

  /** The code of functions and scripts is not changed, since only a person knows what it means. */
  code(values: Json, place: string): void {
    if (!this.isFirst) return;
    for (const [port, kind] of [["outs.functions", "function"], ["outs.scripts", "script"]] as const) {
      for (const [name, newest] of Object.entries((values[port] ?? {}) as Record<string, Json>)) {
        const versions = [["", newest.code], ...Object.entries((newest.old ?? {}) as Record<string, Json>).map(([version, { code }]) => [`, version ${version}`, code])];
        for (const [version, code] of versions) {
          const where = `The ${kind} ${name}${version}, in ${place},`;
          for (const word of new Set(String(code).match(/(["'`])(failed|problem)\1/g) ?? [])) {
            this.notes.add(`${where} has ${word} in its code. If it is compared with a status from MiXion, write "error" instead.`);
          }
          if (/\.device\b/.test(String(code))) this.notes.add(`${where} has .device in its code. If it reads who has done something in MiXion, write .client instead.`);
        }
      }
    }
  }

  definition(def: Json): Json {
    const id = `${def.name}@${def.version}`;
    const parents = NEW_PARENTS[def.name];
    const ports = (kind: string) =>
      Object.fromEntries(
        Object.entries((def[kind] ?? {}) as Record<string, Json>).map(([name, port]) => {
          const statuses = this.statuses(id, `${kind}.${name}`);
          const changed = this.#references(port);
          if (statuses && changed.options) changed.options = changed.options.map((option: string) => statuses[option] ?? option);
          if (statuses && changed.default !== undefined) changed.default = statuses[changed.default] ?? changed.default;
          // It is inherited now, and a type may not change that of its parent.
          if (parents && changed.type === "video") delete changed.formats;
          return [this.port(id, `${kind}.${name}`).slice(kind.length + 1), changed];
        }),
      );
    return {
      ...def,
      name: nameOf(def.name),
      extends: parents ? parents.map((parent) => `${parent}@1`) : (def.extends ?? []).map(newType),
      ...Object.fromEntries(["ins", "outs", "events", "calls"].map((kind) => [kind, ports(kind)])),
    };
  }

  /** `of` in a port tells which type of object it refers to. */
  #references(port: Json): Json {
    if (Array.isArray(port)) return port.map((item) => this.#references(item));
    if (!isPlainObject(port)) return port;
    return Object.fromEntries(Object.entries(port).map(([key, item]) => [key, key === "of" && typeof item === "string" ? newType(item) : this.#references(item)]));
  }

  permissions({ control, ...rest }: Json, plugin = ""): Json {
    const { share, read, use = control, create, act, edit } = rest;
    /** What could be done with a session can now be done with a session and with a harness. */
    const both = (list: string[] = []) => list.flatMap((type) => (type === "Session" ? ["Harness", "Session"] : [newType(type)]));
    const names = (list: string[] = []) => list.map(newType);
    const shares = control === undefined ? [] : (NEW_SHARES[plugin] ?? []);
    const wanted = FOR_HARNESSES[plugin] ?? {};
    const all = (action: string, list: string[]) => [...new Set([...list, ...(wanted[action] ?? [])])];
    if (Object.keys(wanted).length > 0) {
      this.notes.add(`The plugin ${plugin} got the permissions that it needs now that a harness and its session are two objects. They are in Administration.`);
    }
    return {
      ...rest,
      share: all("share", [...names(share), ...shares]),
      read: all("read", both(read)),
      use: all("use", both(use)),
      // Before `edit` was a permission of its own, whoever could control something could also change it.
      edit: all("edit", both(edit ?? control)),
      create: all("create", names(create)),
      act: all("act", names(act)),
    };
  }
}

// --- The data folder ---

export interface Conversion {
  /** False if everything has the new names already. */
  isChanged: boolean;
  /** What a person must look at, in whole sentences. */
  notes: string[];
  /** Where the data folder from before is. */
  old?: string;
}

export interface ConvertOptions {
  root: string;
  /** The data folder of MiXion. */
  data: string;
  /** Where the backup is made. It must not exist yet. */
  backup: string;
  /** Where MiXion answers if it is running. */
  ports?: number[];
}

/** Makes a backup, converts a copy, and replaces the data folder if everything went well. */
export async function convert({ root, data, backup, ports = [] }: ConvertOptions): Promise<Conversion> {
  if (!existsSync(join(data, "hub.sqlite"))) throw new Error(`There is nothing to convert in ${data}`);
  await refuseIfRunning(ports);
  if (!isOld(data)) return { isChanged: false, notes: [] };
  await backUp({ root, data, folder: backup });
  const waiting = `${resolve(data)}.unfinished`;
  rmSync(waiting, { recursive: true, force: true });
  try {
    await copyStored(dataIn(backup), waiting);
    const notes = convertFolder(waiting);
    const old = replaceData(data, waiting);
    return { isChanged: true, notes, ...(old && { old }) };
  } catch (error) {
    throw new Error(`Nothing was changed, since the data could not be converted: ${(error as Error).message}`);
  } finally {
    rmSync(waiting, { recursive: true, force: true });
  }
}

/** Converts a copy of what is in a backup, and removes the copy again. */
export async function tryConvert(backup: string): Promise<Conversion> {
  const from = dataIn(backup);
  const folder = mkdtempSync(join(tmpdir(), "mixion-convert-"));
  try {
    const copy = join(folder, "data");
    await copyStored(from, copy);
    return isOld(copy) ? { isChanged: true, notes: convertFolder(copy) } : { isChanged: false, notes: [] };
  } finally {
    // It has the same keys and passwords as the backup.
    rmSync(folder, { recursive: true, force: true });
  }
}

const hubFile = (folder: string) => join(folder, "hub.sqlite");
const recorderFile = (folder: string) => join(folder, "plugins/recorder/history.sqlite");
const approvalsFile = (folder: string) => join(folder, "plugins.json");

function withDatabase<T>(file: string, use: (db: Database, version: number) => T): T {
  const db = new Database(file, { readwrite: true });
  try {
    return use(db, (db.query("PRAGMA user_version").get() as { user_version: number }).user_version);
  } finally {
    db.close();
  }
}
const isBefore = (file: string, version: number) => existsSync(file) && withDatabase(file, (_, found) => found > 0 && found < version);
/** Only a hub from before tells that the approvals lack what a harness needs. */
const isOldApproval = ({ permissions = {}, operators }: Json) => "control" in permissions || operators !== undefined;
const readApprovals = (folder: string): Record<string, Json> =>
  existsSync(approvalsFile(folder)) ? JSON.parse(readFileSync(approvalsFile(folder), "utf8")) : {};

const isOld = (folder: string) =>
  isBefore(hubFile(folder), HUB_VERSION) || isBefore(recorderFile(folder), RECORDER_VERSION) || Object.values(readApprovals(folder)).some(isOldApproval);

/** Returns what a person must look at. */
function convertFolder(folder: string): string[] {
  const isFirst = isBefore(hubFile(folder), RENAMED_IN) || Object.values(readApprovals(folder)).some(isOldApproval);
  const isHubOld = isBefore(hubFile(folder), HUB_VERSION);
  const converter = new Converter(isFirst);
  // The history needs the types of the objects, also if the hub has been converted already.
  if (existsSync(hubFile(folder))) withDatabase(hubFile(folder), (db, version) => convertHub(db, version, converter));
  if (isBefore(recorderFile(folder), RECORDER_VERSION)) withDatabase(recorderFile(folder), (db) => convertHistory(db, converter));
  const approvals = Object.entries(readApprovals(folder));
  if (isHubOld || isFirst) {
    const converted = approvals.map(([id, approval]) => {
      const { permissions, operators, ...rest } = approval;
      return [id, { permissions: converter.permissions(permissions, id), ...rest, ...(operators !== undefined && { nodeTypes: operators }) }];
    });
    writeFileSync(approvalsFile(folder), `${JSON.stringify(Object.fromEntries(converted), null, 2)}\n`);
  }
  // What the sessions said to Pi, and the pictures in them. The session manager has files of its own.
  for (const left of ["pi/conversations", "pi/pictures", "basic/pictures"]) if (isHubOld) rmSync(join(folder, "plugins", left), { recursive: true, force: true });
  return [...converter.notes];
}

function convertHub(db: Database, version: number, converter: Converter): void {
  const tables = new Set((db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(({ name }) => name));
  const rows = (table: string, key: string) =>
    tables.has(table)
      ? (db.query(`SELECT ${key} AS key, data FROM ${table}`).all() as { key: string | number; data: string }[]).map(({ key, data }) => ({ key, data: JSON.parse(data) as Json }))
      : [];
  /** Changes each row, and its key if `newKey` gives another one. */
  const change = (table: string, key: string, to: (data: Json, key: string) => Json, newKey = (key: string) => key) => {
    const all = rows(table, key).map((row) => [newKey(String(row.key)), JSON.stringify(to(row.data, String(row.key))), row.key] as const);
    for (const [id, data, before] of all) db.run(`UPDATE ${table} SET ${key} = ?, data = ? WHERE ${key} = ?`, [id, data, before]);
  };

  for (const { data } of rows("types", "position")) converter.addType(`${data.name}@${data.version}`, data.extends ?? []);
  for (const { data } of rows("objects", "position")) converter.addObject(data);
  if (version === 0 || version >= HUB_VERSION) return;

  const gone = new Set(rows("objects", "position").filter(({ data }) => isGone(data.lineage)).map(({ data }) => data.id as string));
  const sessions = rows("objects", "position").filter(({ data }) => data.lineage.includes("Session@1") && !data.parent);
  if (sessions.length > 0) converter.notes.add(`The old sessions were left out, which were ${sessions.length}. The backup still has them.`);
  /** Removes rows that are about a session from before, or about the program that ran it. */
  const drop = (table: string, key: string, is: (data: Json, key: string) => boolean) => {
    for (const row of rows(table, key)) if (is(row.data, String(row.key))) db.run(`DELETE FROM ${table} WHERE ${key} = ?`, [row.key]);
  };
  const isGoneLink = ({ id, from, to, through }: Json) => {
    const is = [from, to].some((ref: string) => gone.has(ref.slice(0, ref.indexOf("#"))));
    // The flow server makes those of a flow again.
    if (is && ![through?.client, through?.device].includes("plugin-flow")) {
      converter.notes.add(`The link ${id} from ${from} to ${to} was left out, since it belonged to a session from before. Make it again with a harness if you need it.`);
    }
    return is;
  };

  const newId = (id: string) => OBJECTS[id] ?? id;
  const newLineage = (type: string, lineage: string[]) => {
    const name = nameOf(type);
    return [...new Set([...lineage.map(newType), ...(NEW_PARENTS[name] ?? []).map((parent) => `${parent}@1`)])];
  };
  db.transaction(() => {
    // The plugins define their harness types when they start.
    drop("types", "position", ({ name, version }) => converter.lineage(`${name}@${version}`).includes("Harness"));
    drop("links", "position", isGoneLink);
    drop("objects", "position", ({ id }) => gone.has(id));
    drop("recorded", "position", ({ object }) => gone.has(object));
    drop("mandates", "position", ({ object }) => gone.has(object));
    drop("object_values", "object", (_, object) => gone.has(object));
    change("types", "position", (type) => converter.definition(type));
    change("objects", "position", (object) => {
      const { id, type, lineage, parent, recorded, missing, createdBy } = object;
      const renamed = (ports: string[]) => ports.map((port) => converter.port(type, port));
      return {
        ...object,
        id: newId(id),
        type: newType(type),
        lineage: newLineage(type, lineage),
        ...(parent && { parent: newId(parent) }),
        ...(recorded && { recorded: renamed(recorded) }),
        ...(missing && { missing: renamed(missing) }),
        ...(createdBy && { createdBy: byClient(createdBy) }),
      };
    });
    change("links", "position", (link) => {
      const place = `The link ${link.id}`;
      return {
        ...link,
        from: converter.reference(link.from, place),
        to: converter.reference(link.to, place),
        ...(link.createdBy && { createdBy: byClient(link.createdBy) }),
        ...(link.through && { through: byClient(link.through) }),
      };
    });
    change("recorded", "position", ({ object, ports, ...rest }) => ({
      object: newId(object),
      ...rest,
      ports: ports.map((port: string) => converter.portOf(object, port, "The Recorder")),
    }));
    change("mandates", "position", (mandate) => ({ ...mandate, object: newId(mandate.object), by: byClient(mandate.by) }));
    if (tables.has("agents")) change("agents", "id", (agent) => ({ ...agent, permissions: converter.permissions(agent.permissions) }));
    if (tables.has("object_values")) {
      change(
        "object_values",
        "object",
        (values, object) => {
          const type = converter.typeOf(object) ?? "";
          if (converter.lineage(type).includes("Functions")) converter.code(values, object);
          return Object.fromEntries(Object.entries(values).map(([port, value]) => [converter.port(type, port), converter.value(type, port, value, object)]));
        },
        newId,
      );
    }
    const pluginOf = (uid: string) => /^plugin-(.+)$/.exec(uid)?.[1];
    change(tables.has("devices") ? "devices" : "clients", "uid", (client, uid) => ({
      ...client,
      permissions: converter.permissions(client.permissions, pluginOf(uid)),
      answered: converter.permissions(client.answered, pluginOf(uid)),
    }));
    if (tables.has("devices")) db.run("ALTER TABLE devices RENAME TO clients");
    db.run(`PRAGMA user_version = ${HUB_VERSION}`);
  })();
}

function convertHistory(db: Database, converter: Converter): void {
  const ports = db.query("SELECT id, object, port FROM ports").all() as { id: number; object: string; port: string }[];
  db.transaction(() => {
    for (const { id, object, port } of ports) {
      const type = converter.typeOf(object);
      const renamed = converter.portOf(object, port, "The Recorder");
      db.run("UPDATE ports SET object = ?, port = ? WHERE id = ?", [OBJECTS[object] ?? object, renamed, id]);
      // There can be millions of values, so only ports that need it are read, and each different value once.
      if (type === undefined || !converter.changesValues(type, port)) continue;
      const values = db.query("SELECT DISTINCT value FROM entries WHERE port = ?").all(id) as { value: string }[];
      for (const { value } of values) {
        const changed = JSON.stringify(converter.value(type, port, JSON.parse(value), object));
        if (changed !== value) db.run("UPDATE entries SET value = ? WHERE port = ? AND value = ?", [changed, id, value]);
      }
    }
    db.run(`PRAGMA user_version = ${RECORDER_VERSION}`);
  })();
}

// --- Files with flows ---

/** The file tells the types of the objects in the flow, so nothing else is needed. */
export function convertFlowFile(file: Json): { file: Json; notes: string[] } {
  if (!isPlainObject(file) || file.mixion !== "flow" || !isPlainObject(file.draft)) throw new Error("The file does not contain a flow");
  if (Number(file.version) >= FLOW_FILE_VERSION) throw new Error("The flow in the file has the new names already");
  const converter = new Converter(Number(file.version) < 2);
  const devices = (file.devices ?? {}) as Record<string, Json>;
  for (const [id, { type }] of Object.entries(devices)) converter.objects.set(id, type);
  const functions = Object.entries((file.code ?? {}) as Record<string, Json>).map(([type, { code }]) => [type, { code }]);
  converter.code({ "outs.functions": Object.fromEntries(functions) }, "the file");
  const converted = {
    ...file,
    version: FLOW_FILE_VERSION,
    draft: converter.flow(file.draft, `The flow ${file.name ?? ""}`.trim()),
    ...(file.devices !== undefined && {
      devices: Object.fromEntries(Object.entries(devices).map(([id, device]) => [OBJECTS[id] ?? id, { ...device, type: newType(device.type) }])),
    }),
  };
  return { file: converted, notes: [...converter.notes] };
}
