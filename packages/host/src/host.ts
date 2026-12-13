// Runs plugins and serves their web apps (DESIGN 14.2).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHub, type Hub, type TypeDef } from "@mixion/sdk";
import { Approvals } from "./approvals";
import { findPlugins, needsBuild, type Plugin } from "./plugins";
import { type ProcessStatus, Supervisor } from "./supervisor";
import { serveWeb } from "./web";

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
  },
  events: { crashed: { data: { plugin: "string", exitCode: "integer" } } },
  calls: { restart: { args: { plugin: "string" }, description: "Restart the program of a plugin" } },
} as const satisfies TypeDef;

export async function startHost(options: HostOptions): Promise<Host> {
  const { root, hubUrl, port = 7400, log = console.log } = options;
  const plugins = findPlugins(root, log);
  for (const plugin of plugins) await build(plugin, root, log);

  const server = serveWeb({ listenOn: "127.0.0.1", port, hubUrl }, plugins);
  const url = `http://localhost:${server.port}`;
  const outside = options.network ? openNetwork(options.network, plugins, log) : null;

  const state = new Map(
    plugins.map(({ id, title, web, server }) => [
      id,
      {
        title,
        program: (server ? "stopped" : "none") as ProcessStatus | "unapproved" | "none",
        restarts: 0,
        ...(web && { app: `${url}/apps/${id}/` }),
      },
    ]),
  );
  let publish = (): void => {};
  let onCrash = (_plugin: string, _exitCode: number): void => {};

  const supervisors = new Map<string, Supervisor>();
  let isStopping = false;
  const startProgram = ({ id, title, folder }: Plugin, server: string, key: string) => {
    const supervisor = new Supervisor({
      name: id,
      command: [process.execPath, join(import.meta.dir, "run-plugin.ts"), server],
      cwd: folder,
      env: { MIXION_URL: hubUrl, MIXION_UID: uidOf(id), MIXION_NAME: title, MIXION_KEY: key },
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
  const approvals = new Approvals(options.data);
  void (async () => {
    for (const plugin of plugins) {
      if (!plugin.server) continue;
      const key = await keyFor(plugin, hub, approvals);
      if (isStopping) return;
      if (key) {
        startProgram(plugin, plugin.server, key);
        continue;
      }
      state.set(plugin.id, { ...state.get(plugin.id)!, program: "unapproved" });
      publish();
      log(`${plugin.title} has not been approved. See what it asks for: bun mixion plugin approve ${plugin.id}`);
    }
  })().catch((error) => log(`The plugins could not be started: ${error.message}`));
  void (async () => {
    const self = await hub.share(await hub.defineType(HOST_TYPE), { key: "host", name: "Host" });
    self.outs.address.set(url);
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

/** Null if the plugin wants more than somebody has approved. */
async function keyFor(plugin: Plugin, hub: Hub, approvals: Approvals): Promise<string | null> {
  const { id, title: name, permissions } = plugin;
  if (!approvals.covers(plugin)) {
    if (!plugin.isOwn) return null;
    approvals.approve(plugin);
  }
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
  const shared = ["core", "sdk"].map((name) => join(root, "packages", name, "src"));
  if (!needsBuild(plugin, shared)) return;
  log(`Building ${plugin.title}`);
  const result = Bun.spawnSync([process.execPath, "run", "build"], { cwd: plugin.folder });
  if (result.exitCode === 0) return;
  log(`${plugin.title} could not be built:\n${result.stdout}${result.stderr}`);
}
