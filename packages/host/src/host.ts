// Runs plugins and serves their web apps (DESIGN 14.2).

import { join } from "node:path";
import { createHub, type TypeDef } from "@mixion/sdk";
import { findPlugins, needsBuild, type Plugin } from "./plugins";
import { type ProcessStatus, Supervisor } from "./supervisor";
import { serveWeb } from "./web";

export interface HostOptions {
  /** The folder that contains `apps` and `plugins`. */
  root: string;
  hubUrl: string;
  /** 0 picks a free port. */
  port?: number;
  firstDelayMs?: number;
  log?: (text: string) => void;
}

export interface Host {
  readonly url: string;
  readonly plugins: readonly Plugin[];
  stop(): Promise<void>;
}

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
          /** "none" if the plugin has no background program. */
          program: { type: "enum", options: ["running", "restarting", "stopped", "none"] },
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

  const server = serveWeb(port, hubUrl, plugins);
  const url = `http://localhost:${server.port}`;

  const state = new Map(
    plugins.map(({ id, title, web, server }) => [
      id,
      {
        title,
        program: (server ? "stopped" : "none") as ProcessStatus | "none",
        restarts: 0,
        ...(web && { app: `${url}/apps/${id}/` }),
      },
    ]),
  );
  let publish = (): void => {};
  let onCrash = (_plugin: string, _exitCode: number): void => {};

  const supervisors = new Map<string, Supervisor>();
  for (const { id, title, folder, server } of plugins) {
    if (!server) continue;
    const supervisor = new Supervisor({
      name: id,
      command: [process.execPath, join(import.meta.dir, "run-plugin.ts"), server],
      cwd: folder,
      env: { MIXION_URL: hubUrl, MIXION_UID: `plugin-${id}`, MIXION_NAME: title },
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
  }

  const hub = createHub({ url: hubUrl, uid: "host", name: "Host", onWarning: log });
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
    plugins,
    async stop() {
      await Promise.all([...supervisors.values()].map((supervisor) => supervisor.stop()));
      hub.close();
      await server.stop(true);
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
