// Runs plugins and serves their web apps (DESIGN 14.2).

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isNothing } from "@mixion/core";
import { createHub, type Hub, type TypeDef } from "@mixion/sdk";
import { Approvals, describePermissions } from "./approvals";
import { findPlugins, needsBuild, type Plugin } from "./plugins";
import { type ProcessStatus, Supervisor } from "./supervisor";
import { iconAddress, serveWeb } from "./web";

/** Makes the web apps reachable from other machines, always encrypted (DESIGN 12.6). */
export interface HostNetworkOptions {
  /** The name in the certificate. */
  hostname: string;
  port: number;
  certFile: string;
  keyFile: string;
  /** The address of the hub for other machines. */
  hubUrl: string;
}

export interface HostOptions {
  /** The folder that contains `apps` and `plugins`. */
  root: string;
  /** The folder that remembers which plugins have been approved. */
  data: string;
  hubUrl: string;
  /** Proves to the hub that this is the Host. */
  hubKey: string;
  network?: HostNetworkOptions;
  /** 0 picks a free port. */
  port?: number;
  firstDelayMs?: number;
  log?: (text: string) => void;
}

export interface Host {
  readonly url: string;
  /** The address for other machines. */
  readonly networkUrl: string | null;
  readonly plugins: readonly Plugin[];
  stop(): Promise<void>;
}

export const HOST_UID = "host";
const uidOf = (plugin: string) => `plugin-${plugin}`;

const HOST_TYPE = {
  name: "mixion.Host",
  version: 1,
  description: "Runs plugins and serves their web apps",
  tags: ["system"],
  outs: {
    address: "string",
    plugins: {
      type: "map",
      items: {
        type: "struct",
        fields: {
          title: "string",
          /** "unapproved" if somebody must approve it first, and "none" if it has no program. */
          program: { type: "enum", options: ["running", "restarting", "stopped", "unapproved", "none"] },
          restarts: "integer",
          app: { type: "string", default: "", description: "The address of its web app" },
        },
      },
    },
    about: {
      type: "map",
      description: "What each plugin is, and what it contains",
      items: {
        type: "struct",
        fields: {
          title: "string",
          description: "string",
          version: "string",
          author: "string",
          license: "string",
          homepage: "string",
          repository: "string",
          /** Its address at the Host. Empty without one, or before it has been approved. */
          icon: "string",
          isOwn: { type: "boolean", description: "It belongs to MiXion, and needs no approval" },
          parts: { type: "list", items: { type: "enum", options: ["server", "web", "operators"] } },
          asksFor: { type: "list", items: "string", description: "The permissions that it wants" },
        },
      },
    },
  },
  events: { crashed: { data: { plugin: "string", exitCode: "integer" } } },
  calls: { restart: { args: { plugin: "string" }, description: "Restart the program of a plugin" } },
} as const satisfies TypeDef;

interface PluginState {
  title: string;
  program: ProcessStatus | "unapproved" | "none";
  restarts: number;
  app?: string;
}

export async function startHost(options: HostOptions): Promise<Host> {
  const { root, hubUrl, port = 7400, log = console.log } = options;
  const plugins = findPlugins(root, log);
  const approvals = new Approvals(options.data);
  // Nothing of the others is used: building runs their code, and their web apps would have the
  // same permissions as the browser.
  const approved = plugins.filter((plugin) => plugin.isOwn || approvals.covers(plugin));
  for (const plugin of approved) await build(plugin, root, log);

  const server = serveWeb({ listenOn: "127.0.0.1", port, hubUrl }, approved);
  const url = `http://localhost:${server.port}`;
  const outside = options.network ? openNetwork(options.network, approved, log) : null;

  const state = new Map(
    plugins.map((plugin) => {
      const { id, title, web, server } = plugin;
      const isApproved = approved.includes(plugin);
      const program = !isApproved ? "unapproved" : server ? "stopped" : "none";
      const app = web && isApproved ? { app: `${url}/apps/${id}/` } : {};
      return [id, { title, program, restarts: 0, ...app } as PluginState] as const;
    }),
  );
  for (const { id, title } of plugins.filter((plugin) => !approved.includes(plugin))) {
    log(`${title} has not been approved. See what it asks for: bun mixion plugin approve ${id}`);
  }
  const describe = (plugin: Plugin) => {
    const { title, about, isOwn, permissions } = plugin;
    const parts = (["server", "web", "operators"] as const).filter((part) => plugin[part]);
    const asksFor = isNothing(permissions) ? [] : describePermissions(permissions);
    return { title, ...about, icon: approved.includes(plugin) ? iconAddress(plugin) : "", isOwn, parts, asksFor };
  };
  const operators = approved.flatMap(({ id, operators }) => (operators ? { plugin: id, file: operators } : []));
  let publish = (): void => {};
  let onCrash = (_plugin: string, _exitCode: number): void => {};

  const supervisors = new Map<string, Supervisor>();
  let isStopping = false;
  const startProgram = ({ id, title, folder }: Plugin, server: string, key: string) => {
    const supervisor = new Supervisor({
      name: id,
      command: [process.execPath, join(import.meta.dir, "run-plugin.ts"), server],
      cwd: folder,
      env: {
        MIXION_URL: hubUrl,
        MIXION_UID: uidOf(id),
        MIXION_NAME: title,
        MIXION_KEY: key,
        /** A folder where the program can keep its files. */
        MIXION_DATA: join(resolve(options.data), "plugins", id),
        /** For the flow server. */
        MIXION_OPERATORS: JSON.stringify(operators),
      },
      ...(options.firstDelayMs !== undefined && { firstDelayMs: options.firstDelayMs }),
      onOutput: (line) => log(`[${id}] ${line}`),
      onStatus: (program, restarts, exitCode) => {
        state.set(id, { ...state.get(id)!, program, restarts });
        publish();
        if (program !== "restarting") return;
        log(`[${id}] stopped with code ${exitCode}, and will be restarted`);
        onCrash(id, exitCode ?? -1);
      },
    });
    supervisors.set(id, supervisor);
  };

  const hub = createHub({ url: hubUrl, uid: HOST_UID, name: "Host", key: options.hubKey, onWarning: log });
  void (async () => {
    for (const plugin of approved) {
      if (!plugin.server) continue;
      const key = await keyFor(plugin, hub, approvals);
      if (isStopping) return;
      startProgram(plugin, plugin.server, key);
    }
  })().catch((error) => log(`The plugins could not be started: ${error.message}`));
  void (async () => {
    const self = await hub.share(await hub.defineType(HOST_TYPE), { key: "host", name: "Host" });
    self.outs.address.set(url);
    self.outs.about.set(Object.fromEntries(plugins.map((plugin) => [plugin.id, describe(plugin)])));
    publish = () => self.outs.plugins.set(Object.fromEntries(state));
    publish();
    onCrash = (plugin, exitCode) => self.events.crashed.emit({ plugin, exitCode });
    self.calls.restart.handle(async ({ plugin }) => {
      const supervisor = supervisors.get(plugin);
      if (!supervisor) throw new Error(`There is no plugin "${plugin}" with a program`);
      await supervisor.restart();
    });
  })().catch((error) => log(`The Host could not share itself: ${error.message}`));

  return {
    url,
    networkUrl: outside?.url ?? null,
    plugins,
    async stop() {
      isStopping = true;
      await Promise.all([...supervisors.values()].map((supervisor) => supervisor.stop()));
      hub.close();
      await Promise.all([server.stop(true), outside?.stop()]);
    },
  };
}

async function keyFor(plugin: Plugin, hub: Hub, approvals: Approvals): Promise<string> {
  const { id, title: name, permissions } = plugin;
  if (!approvals.covers(plugin)) approvals.approve(plugin); // One of our own, perhaps a new version.
  const { calls, outs } = hub.object("hub/devices", "Devices@1");
  const uid = uidOf(id);
  // An administrator may have changed the permissions since, so they are only set once.
  if (!approvals.isNew(id) && (await outs.devices.get())?.[uid]) return (await calls.newKey({ uid })).key;
  const { key } = await calls.add({ uid, name, permissions });
  approvals.markUsed(id);
  return key;
}

function openNetwork(options: HostNetworkOptions, plugins: Plugin[], log: (text: string) => void) {
  const { hostname, certFile, keyFile, hubUrl } = options;
  const read = () => ({ cert: readFileSync(certFile, "utf8"), key: readFileSync(keyFile, "utf8") });
  let tls = read();
  const open = (port: number) => serveWeb({ listenOn: "0.0.0.0", port, hubUrl, tls }, plugins);
  let server = open(options.port);
  const port = server.port!;
  const timer = setInterval(async () => {
    try {
      const now = read();
      if (now.cert === tls.cert && now.key === tls.key) return;
      await server.stop(true);
      tls = now;
      server = open(port);
    } catch (error) {
      log(`The renewed certificate is not used: ${(error as Error).message}`);
    }
  }, 60 * 60 * 1000);
  return {
    url: `https://${hostname}:${port}`,
    stop: () => {
      clearInterval(timer);
      return server.stop(true);
    },
  };
}

async function build(plugin: Plugin, root: string, log: (text: string) => void): Promise<void> {
  const shared = ["core", "sdk", "ui"].map((name) => join(root, "packages", name, "src"));
  if (!needsBuild(plugin, shared)) return;
  log(`Building ${plugin.title}`);
  const result = Bun.spawnSync([process.execPath, "run", "build"], { cwd: plugin.folder });
  if (result.exitCode === 0) return;
  log(`${plugin.title} could not be built:\n${result.stdout}${result.stderr}`);
}
