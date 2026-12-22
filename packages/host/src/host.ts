// Runs plugins and serves their web apps (DESIGN 14.2).

import { MixionError } from "@mixion/core";
import { type CertificateFiles, serveWithCertificate } from "@mixion/hub";
import { createHub, type TypeDef } from "@mixion/sdk";
import { effectOf, follow, type FollowMode } from "./follow";
import { describe, PluginManager } from "./manager";
import { ControlFiles } from "./controls";
import { type NetworkPorts, shareNetwork } from "./network";
import type { Trust } from "./trust";
import { serveWeb } from "./web";

/** Makes the web apps reachable from other machines, always encrypted (DESIGN 12.6). */
export interface HostNetworkOptions extends CertificateFiles {
  /** The names and addresses in the certificate. The first is shown to people. */
  hostnames: string[];
  port: number;
  /** Where the hub is for other machines. */
  hubPort: number;
  /** The file that makes tablets trust the certificate, if it is MiXion's own. */
  rootFile?: string;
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
  /** The certificate was given at the start, so it cannot be changed in Administration. */
  isCertificateGiven?: boolean;
  /** What other machines will use, if they are let in. */
  networkPorts?: NetworkPorts;
  /** 0 picks a free port. */
  port?: number;
  firstDelayMs?: number;
  /** Uses changes to the files while it runs. */
  follow?: FollowMode;
  /** For tests: how often it looks for them. */
  followMs?: number;
  /** Restarts the hub and the Host. */
  onRestart?: () => void;
  log?: (text: string) => void;
}

export interface Host {
  readonly url: string;
  /** The address for other machines. */
  readonly networkUrl: string | null;
  stop(): Promise<void>;
}

export const HOST_UID = "host";

export const HOST_TYPE = {
  name: "mixion.Host",
  version: 2,
  description: "Runs plugins and serves their web apps",
  icon: "hard-drives",
  tags: ["system"],
  outs: {
    address: { type: "string", description: "The address of MiXion in a browser" },
    updated: { type: "time", description: "When something was last changed while it ran, such as a web app" },
    needsRestart: {
      type: "boolean",
      default: false,
      description: "There is a new version of the hub, the Host or what all programs share",
    },
    plugins: {
      type: "map",
      description: "How each plugin works now, by its name",
      items: {
        type: "struct",
        fields: {
          title: "string",
          /** "unconfigured" if settings are missing, and "none" if it has no program. */
          program: {
            type: "enum",
            options: ["running", "restarting", "stopped", "unapproved", "unconfigured", "off", "none"],
          },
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
          parts: { type: "list", items: { type: "enum", options: ["server", "web", "nodeTypes", "controls"] } },
          asksFor: { type: "list", items: "string", description: "The permissions that it wants" },
        },
      },
    },
  },
  events: {
    crashed: {
      description: "The background program of a plugin has stopped by itself",
      data: {
        plugin: { type: "string", description: "The name of the plugin" },
        exitCode: { type: "integer", description: "The exit code of the program" },
      },
    },
  },
} as const satisfies TypeDef;

export async function startHost(options: HostOptions): Promise<Host> {
  const { root, data, hubUrl, port = 7400, firstDelayMs, onRestart, log = console.log } = options;
  const hub = createHub({ url: hubUrl, uid: HOST_UID, name: "Host", key: options.hubKey, onWarning: log });
  let onFiles = async (_files: string[]): Promise<void> => {};
  let markReady = (): void => {};
  let stopNetwork = (): void => {};
  const ready = new Promise<void>((resolve) => (markReady = resolve));
  // It begins before anything is built, so that nothing is missed.
  const following =
    options.follow &&
    follow({ root, mode: options.follow, log, onChange: (files) => ready.then(() => onFiles(files)), ...(options.followMs && { pauseMs: options.followMs }) });
  const manager = new PluginManager({ root, data, hubUrl, hub, firstDelayMs, log });
  await manager.prepare();

  const active = () => manager.active();
  const controls = new ControlFiles(log);
  const { network } = options;
  const outside =
    network &&
    serveWithCertificate(
      network,
      network.port,
      (port, tls) => {
        // The hub has the same names, and only answers to them.
        const hubUrl = (name: string) => `wss://${network.hostnames.includes(name) ? name : network.hostnames[0]}:${network.hubPort}`;
        return serveWeb({ listenOn: "0.0.0.0", port, hubUrl, controls, trust: () => trust, tls }, active);
      },
      log,
    );
  const trust: Trust = {
    addresses: outside ? network!.hostnames.map((name) => `https://${name}:${outside.port}`) : [],
    rootFile: network?.rootFile,
    certFile: network?.certFile,
  };
  const server = serveWeb({ listenOn: "127.0.0.1", port, hubUrl: () => hubUrl, controls, trust: () => trust }, active);
  const url = `http://localhost:${server.port}`;

  manager.startPrograms().catch((error) => log(`The plugins could not be started: ${error.message}`));
  shareSelf().catch((error) => log(`The Host could not share itself: ${error.message}`));

  async function shareSelf(): Promise<void> {
    const self = await hub.share(await hub.defineType(HOST_TYPE), { key: "host", name: "Host" });
    const { calls, outs } = await hub.share("Plugins@1", { key: "plugins", name: "Plugins" });
    const told = <A extends { plugin: string }>(what: string, action: (args: A) => Promise<void>) => {
      return (args: A, { by }: { by: { client: string } }) => {
        log(`${by.client} ${what} the plugin ${args.plugin}`);
        return action(args);
      };
    };
    calls.approve.handle(told("approves", ({ plugin, ...seen }) => manager.approve(plugin, seen)));
    calls.turnOn.handle(told("turns on", ({ plugin }) => manager.turnOn(plugin)));
    calls.turnOff.handle(told("turns off", ({ plugin }) => manager.turnOff(plugin)));
    calls.restart.handle(told("restarts", ({ plugin }) => manager.restart(plugin)));
    // The values are not told to the log, since some are secret.
    calls.configure.handle(told("changes the settings of", ({ plugin, values, clear }) => manager.configure(plugin, values, clear)));
    calls.detect.handle(({ plugin }) => manager.detect(plugin));
    calls.refresh.handle(() => manager.refresh());
    calls.restartAll.handle((_, { by }) => {
      if (!onRestart) throw new MixionError("denied", "MiXion was not started in a way that can restart it");
      log(`${by.client} restarts MiXion`);
      // After the answer has been sent.
      setTimeout(onRestart, 200);
    });

    stopNetwork = await shareNetwork(hub, {
      data,
      isOpen: Boolean(network),
      isGiven: options.isCertificateGiven ?? false,
      ports: options.networkPorts ?? { port: 7401, hubPort: 7421 },
      log,
    });

    self.outs.address.set(url);
    manager.onChange = () => {
      const plugins = manager.list();
      self.outs.about.set(
        Object.fromEntries(
          plugins.map(({ plugin, isActive }) => {
            const about = describe(plugin);
            return [plugin.id, { ...about, icon: isActive ? about.icon : "" }];
          }),
        ),
      );
      outs.settings.set(
        Object.fromEntries(
          plugins
            .filter(({ plugin }) => Object.keys(plugin.settings).length > 0)
            .map(({ plugin }) => [plugin.id, manager.settingsOf(plugin)]),
        ),
      );
      self.outs.plugins.set(
        Object.fromEntries(
          plugins.map(({ plugin: { id, title, web }, isActive, program, restarts }) => {
            return [id, { title, program, restarts, app: web && isActive ? `${url}/apps/${id}/` : "" }];
          }),
        ),
      );
    };
    manager.onChange();
    manager.onCrash = (plugin, exitCode) => self.events.crashed.emit({ plugin, exitCode });
    self.outs.needsRestart.set(false);
    onFiles = async (files) => {
      if (self.outs.needsRestart.value) return; // Everything waits for it, since the parts must fit together.
      const { needsRestart, ...effect } = effectOf(files, root, manager.list().map(({ plugin }) => plugin));
      if (needsRestart) {
        log("There is a new version of MiXion. Restart it in Administration to use it");
        return self.outs.needsRestart.set(true);
      }
      if (!effect.needsRefresh && effect.programs.length === 0) return;
      await manager.useChanges(effect);
      self.outs.updated.set(hub.now());
    };
    markReady();
  }

  return {
    url,
    networkUrl: trust.addresses[0] ?? null,
    async stop() {
      following?.stop();
      stopNetwork();
      await manager.stop();
      hub.close();
      await Promise.all([server.stop(true), outside?.stop()]);
    },
  };
}
