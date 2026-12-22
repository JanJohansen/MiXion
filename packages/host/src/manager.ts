// Decides which plugins are used, builds their web apps and runs their programs (DESIGN 14.2).

import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isNothing, MixionError } from "@mixion/core";
import type { Hub } from "@mixion/sdk";
import { Approvals, describePermissions } from "./approvals";
import { type Found, startDetect } from "./detect";
import { findPlugins, needsBuild, type Plugin } from "./plugins";
import { SettingsStore } from "./settings";
import { type ProcessStatus, Supervisor } from "./supervisor";
import { iconAddress } from "./web";

export interface ManagerOptions {
  root: string;
  data: string;
  hubUrl: string;
  hub: Hub;
  firstDelayMs?: number | undefined;
  log: (text: string) => void;
}

/**
 * "unapproved" if somebody must approve it first, "unconfigured" if settings are missing, and
 * "none" if it has no program.
 */
export type ProgramStatus = ProcessStatus | "unapproved" | "unconfigured" | "off" | "none";

interface Entry {
  plugin: Plugin;
  /** Its web app, nodes and program are used. */
  isActive: boolean;
  program: ProgramStatus;
  restarts: number;
  supervisor?: Supervisor;
  /** While it looks for values for its settings. */
  search?: { stop(): void; done: Promise<void> };
  /** What it found the last time. */
  found?: Found;
  searchProblem: string;
}

export class PluginManager {
  onChange = (): void => {};
  onCrash = (_plugin: string, _exitCode: number): void => {};
  readonly #options: ManagerOptions;
  readonly #approvals: Approvals;
  readonly #settings: SettingsStore;
  readonly #entries = new Map<string, Entry>();
  /** The node types that the running programs know about. */
  #knownNodeTypes: unknown = null;
  /** One thing at a time, since several administrators can press buttons at once. */
  #queue: Promise<unknown> = Promise.resolve();
  #isStopping = false;

  constructor(options: ManagerOptions) {
    this.#options = options;
    this.#approvals = new Approvals(options.data);
    this.#settings = new SettingsStore(options.data);
    for (const plugin of findPlugins(options.root, options.log)) this.#add(plugin);
  }

  /** Those that are used. */
  active(): Plugin[] {
    return [...this.#entries.values()].filter(({ isActive }) => isActive).map(({ plugin }) => plugin);
  }

  list(): readonly Readonly<Entry>[] {
    return [...this.#entries.values()];
  }

  // --- Starting and stopping everything ---

  /** Builds what has changed. Until then, no web app is shown. */
  async prepare(): Promise<void> {
    for (const entry of this.#entries.values()) {
      const { id, title } = entry.plugin;
      if (entry.program === "unapproved") {
        this.#options.log(
          `${title} has not been approved. Do that in MiXion, in Administration, or with: bun mixion plugin approve ${id}`,
        );
      }
      if (entry.program === "unconfigured") {
        this.#options.log(`${title} needs settings. Fill them in in MiXion, in Administration`);
      }
      if (!this.#mayRun(entry)) continue;
      await this.#build(entry.plugin);
      entry.isActive = true;
    }
  }

  /** Needs the hub, so it can take a while. */
  startPrograms(): Promise<void> {
    return this.#inOrder(async () => {
      this.#knownNodeTypes = this.#nodeTypes();
      for (const entry of this.#entries.values()) if (entry.isActive) await this.#startProgram(entry);
    });
  }

  async stop(): Promise<void> {
    this.#isStopping = true;
    for (const entry of this.#entries.values()) endSearch(entry);
    await Promise.all([...this.#entries.values()].map(({ supervisor }) => supervisor?.stop()));
  }

  // --- For administrators ---

  approve(id: string, seen: { asksFor: string[]; parts: string[] }): Promise<void> {
    return this.#inOrder(async () => {
      const { plugin } = this.#find(id);
      // What is on the disk now can be something else than what was shown.
      await this.#refresh();
      const entry = this.#find(id);
      const { asksFor, parts } = describe(entry.plugin);
      if (!isDeepStrictEqual({ asksFor, parts }, { asksFor: seen.asksFor, parts: seen.parts })) {
        throw new MixionError("denied", `${plugin.title} has changed. Look at what it asks for now`);
      }
      if (entry.isActive) return;
      this.#approvals.approve(entry.plugin);
      await this.#activate(entry);
      await this.#renewNodeTypes();
    });
  }

  turnOn(id: string): Promise<void> {
    return this.#inOrder(async () => {
      const entry = this.#find(id);
      if (entry.isActive) return;
      if (!this.#approvals.covers(entry.plugin)) {
        throw new MixionError("denied", `${entry.plugin.title} must be approved first`);
      }
      this.#approvals.setOff(id, false);
      await this.#activate(entry);
      await this.#renewNodeTypes();
    });
  }

  turnOff(id: string): Promise<void> {
    return this.#inOrder(async () => {
      const entry = this.#find(id);
      if (entry.plugin.isOwn) throw new MixionError("denied", `${entry.plugin.title} is a part of MiXion`);
      if (!entry.isActive) return;
      this.#approvals.setOff(id, true);
      await this.#deactivate(entry);
      await this.#renewNodeTypes();
    });
  }

  /** The settings of a plugin, without what is secret. */
  settingsOf(plugin: Plugin) {
    const { search, found, searchProblem } = this.#find(plugin.id);
    return {
      ...this.#settings.describe(plugin),
      canDetect: plugin.detect !== undefined,
      isDetecting: search !== undefined,
      choices: found ?? {},
      problem: searchProblem,
    };
  }

  /** Changes settings, and starts the program with them. */
  configure(id: string, values: Record<string, unknown>, clear: string[]): Promise<void> {
    return this.#inOrder(async () => {
      const entry = this.#find(id);
      const { plugin } = entry;
      if (entry.program === "unapproved") throw new MixionError("denied", `${plugin.title} must be approved first`);
      this.#settings.change(plugin, values, clear);
      if (entry.isActive) {
        await this.#useSettings(entry);
        // It may find something else now, for example in a folder that was added.
        if (entry.search || entry.found || this.#settings.missingFor(plugin).length > 0) this.#search(entry);
      }
      this.onChange();
    });
  }

  /** Looks for values for the settings, and returns when it has finished. */
  async detect(id: string): Promise<void> {
    const entry = this.#find(id);
    const { title, detect } = entry.plugin;
    if (!detect) throw new MixionError("denied", `${title} cannot look for values for its settings`);
    if (!entry.isActive) throw new MixionError("denied", `${title} must be approved and turned on first`);
    if (!entry.search) this.#search(entry);
    await entry.search?.done;
  }

  restart(id: string): Promise<void> {
    return this.#inOrder(async () => {
      const { supervisor, plugin } = this.#find(id);
      if (!supervisor) throw new MixionError("denied", `${plugin.title} has no program that can be restarted`);
      await supervisor.restart();
    });
  }

  /** Finds plugins that have been added, changed or removed since. */
  refresh(): Promise<void> {
    return this.#inOrder(async () => {
      await this.#refresh();
      await this.#renewNodeTypes();
    });
  }

  /** Uses what has changed on the disk: builds web apps, and restarts these programs. */
  useChanges({ needsRefresh, programs }: { needsRefresh: boolean; programs: string[] }): Promise<void> {
    return this.#inOrder(async () => {
      const before = new Map([...this.#entries].map(([id, { supervisor }]) => [id, supervisor]));
      if (needsRefresh) {
        await this.#refresh();
        await this.#renewNodeTypes();
      }
      for (const id of programs) {
        const supervisor = this.#entries.get(id)?.supervisor;
        // Another one has just been started, with the new files.
        if (!supervisor || supervisor !== before.get(id)) continue;
        this.#options.log(`Restarting ${this.#find(id).plugin.title}`);
        await supervisor.restart();
      }
    });
  }

  // --- Helpers ---

  async #refresh(): Promise<void> {
    const found = new Map(findPlugins(this.#options.root, this.#options.log).map((plugin) => [plugin.id, plugin]));
    for (const [id, entry] of [...this.#entries]) {
      if (isDeepStrictEqual(found.get(id), entry.plugin)) {
        found.delete(id);
        if (entry.isActive) await this.#build(entry.plugin);
        continue;
      }
      await this.#deactivate(entry);
      this.#entries.delete(id);
    }
    for (const plugin of found.values()) {
      const entry = this.#add(plugin);
      if (this.#mayRun(entry)) await this.#activate(entry);
    }
    this.onChange();
  }

  #add(plugin: Plugin): Entry {
    const entry: Entry = { plugin, isActive: false, program: "none", restarts: 0, searchProblem: "" };
    entry.program = this.#idleStatus(plugin);
    this.#entries.set(plugin.id, entry);
    return entry;
  }

  #find(id: string): Entry {
    const entry = this.#entries.get(id);
    if (!entry) throw new MixionError("not_found", `There is no plugin "${id}"`);
    return entry;
  }

  #mayRun({ plugin }: Entry): boolean {
    return !["unapproved", "off"].includes(this.#idleStatus(plugin));
  }

  /** What it is while its program does not run. */
  #idleStatus(plugin: Plugin): ProgramStatus {
    if (!plugin.isOwn && !this.#approvals.covers(plugin)) return "unapproved";
    if (!plugin.isOwn && this.#approvals.isOff(plugin.id)) return "off";
    if (this.#settings.missingFor(plugin).length > 0) return "unconfigured";
    return plugin.server ? "stopped" : "none";
  }

  async #activate(entry: Entry): Promise<void> {
    await this.#build(entry.plugin);
    entry.isActive = true;
    entry.program = this.#idleStatus(entry.plugin);
    await this.#startProgram(entry);
    this.onChange();
  }

  async #deactivate(entry: Entry): Promise<void> {
    entry.isActive = false;
    endSearch(entry);
    delete entry.found;
    entry.searchProblem = "";
    await entry.supervisor?.stop();
    delete entry.supervisor;
    entry.program = this.#idleStatus(entry.plugin);
    this.onChange();
  }

  async #startProgram(entry: Entry): Promise<void> {
    const { plugin } = entry;
    const { id, title, folder, server } = plugin;
    if (!server) return;
    if (this.#settings.missingFor(plugin).length > 0) return this.#search(entry);
    const key = await this.#keyFor(plugin);
    if (this.#isStopping) return;
    const { data, hubUrl, log, firstDelayMs } = this.#options;
    entry.supervisor = new Supervisor({
      name: id,
      command: [process.execPath, join(import.meta.dir, "run-plugin.ts"), server],
      cwd: folder,
      env: () => ({
        MIXION_URL: hubUrl,
        MIXION_UID: uidOf(id),
        MIXION_NAME: title,
        MIXION_KEY: key,
        /** A folder where the program can keep its files. */
        MIXION_DATA: join(resolve(data), "plugins", id),
        MIXION_SETTINGS: JSON.stringify(this.#settings.valuesFor(plugin)),
        /** For the flow server. */
        MIXION_NODE_TYPES: JSON.stringify(this.#nodeTypes()),
      }),
      ...(firstDelayMs !== undefined && { firstDelayMs }),
      onOutput: (line) => log(`[${id}] ${line}`),
      onStatus: (program, restarts, exitCode) => {
        if (!entry.isActive) return;
        Object.assign(entry, { program, restarts });
        this.onChange();
        if (program !== "restarting") return;
        log(`[${id}] stopped with code ${exitCode}, and will be restarted`);
        this.onCrash(id, exitCode ?? -1);
      },
    });
  }

  async #useSettings(entry: Entry): Promise<void> {
    const { plugin, supervisor } = entry;
    if (this.#settings.missingFor(plugin).length > 0) {
      await supervisor?.stop();
      delete entry.supervisor;
      entry.program = this.#idleStatus(plugin);
    } else if (supervisor) await supervisor.restart();
    else await this.#startProgram(entry);
  }

  /** Starts `detect` in the background, and fills in what it finds. */
  #search(entry: Entry): void {
    const { plugin } = entry;
    endSearch(entry);
    if (!plugin.detect || this.#isStopping) return;
    const { log } = this.#options;
    const { found, stop } = startDetect(plugin, this.#settings.valuesFor(plugin), (line) => log(`[${plugin.id}] ${line}`));
    const finish = (result: Found, problem: string) =>
      this.#inOrder(async () => {
        if (entry.search !== search) return; // It was stopped, or has begun again.
        delete entry.search;
        entry.found = result;
        entry.searchProblem = problem;
        if (problem) log(`[${plugin.id}] could not look for settings: ${problem}`);
        try {
          if (this.#settings.fillIn(plugin, result)) await this.#useSettings(entry);
        } finally {
          this.onChange();
        }
      });
    const done = found.then(
      (result) => finish(result, ""),
      (error) => finish({}, (error as Error).message),
    );
    const search = { stop, done };
    entry.search = search;
    done.catch((error) => log(`[${plugin.id}] could not use what was found: ${error.message}`));
    this.onChange();
  }

  #nodeTypes(): { plugin: string; file: string }[] {
    return this.active().flatMap(({ id, nodeTypes }) => (nodeTypes ? [{ plugin: id, file: nodeTypes }] : []));
  }

  /** Programs that use node types get them when they start. */
  async #renewNodeTypes(): Promise<void> {
    const nodeTypes = this.#nodeTypes();
    if (isDeepStrictEqual(nodeTypes, this.#knownNodeTypes)) return;
    this.#knownNodeTypes = nodeTypes;
    for (const { plugin, supervisor } of this.#entries.values()) {
      if (plugin.usesNodeTypes) await supervisor?.restart();
    }
  }

  async #keyFor(plugin: Plugin): Promise<string> {
    const { id, title: name, permissions } = plugin;
    if (!this.#approvals.covers(plugin)) this.#approvals.approve(plugin); // One of our own, perhaps a new version.
    const { calls, outs } = this.#options.hub.object("hub/clients", "Clients@1");
    const uid = uidOf(id);
    // An administrator may have changed the permissions since, so they are only set once.
    if (!this.#approvals.isNew(id) && (await outs.clients.get())?.[uid]) return (await calls.newKey({ uid })).key;
    const { key } = await calls.add({ uid, name, permissions });
    this.#approvals.markUsed(id);
    return key;
  }

  async #build(plugin: Plugin): Promise<void> {
    const { root, log } = this.#options;
    const shared = ["core", "sdk", "ui"].map((name) => join(root, "packages", name, "src"));
    if (!needsBuild(plugin, shared)) return;
    log(`Building ${plugin.title}`);
    const build = Bun.spawn([process.execPath, "run", "build"], { cwd: plugin.folder, stdout: "pipe", stderr: "pipe" });
    const texts = await Promise.all([new Response(build.stdout).text(), new Response(build.stderr).text()]);
    if ((await build.exited) !== 0) log(`${plugin.title} could not be built:\n${texts.join("")}`);
  }

  #inOrder<T>(action: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(action);
    this.#queue = result.catch(() => {});
    return result;
  }
}

function endSearch(entry: Entry): void {
  entry.search?.stop();
  delete entry.search;
}

const uidOf = (plugin: string) => `plugin-${plugin}`;

/** For the list of plugins, and to see whether one has changed. */
export function describe(plugin: Plugin) {
  const { title, about, isOwn, permissions } = plugin;
  const parts = (["server", "web", "nodeTypes", "controls"] as const).filter((part) => plugin[part]);
  const asksFor = isNothing(permissions) ? [] : describePermissions(permissions);
  return { title, ...about, icon: iconAddress(plugin), isOwn, parts, asksFor };
}
