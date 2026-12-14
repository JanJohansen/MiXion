// bun mixion start                    starts the hub, the Host and all plugins
//   --dev                             uses changes to MiXion while it runs
// bun mixion plugin new <name>        makes a plugin from the template
// bun mixion plugin add <git url>     installs a plugin from another repository
// bun mixion plugin approve <name>    lets a plugin do what it asks for
// bun mixion backup [folder]          copies everything that is stored
// bun mixion restore <folder>         puts it back

import { randomBytes } from "node:crypto";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type Host, startHost } from "./host";
import { addPlugin } from "./add-plugin";
import { Approvals, describePlugin } from "./approvals";
import { backUp, restore, timeText } from "./backup";
import { createPlugin } from "./new-plugin";
import { findPlugins, type Plugin } from "./plugins";
import { Supervisor } from "./supervisor";

const ROOT = resolve(import.meta.dir, "../../..");
/** What a process ends with when an administrator has asked for a restart. */
const RESTART = 75;
const USAGE = `bun mixion start [--port 7400] [--hub-port 7420] [--data data] [--setup] [--dev] [--every-save]
bun mixion plugin new <name>
bun mixion plugin add <git url>[#version] [--name name]
bun mixion plugin approve <name>
bun mixion backup [folder] [--data data]
bun mixion restore <folder> [--data data] [--replace]

--setup gives a new setup code, for example if the administrator's browser has been lost.
--dev uses new commits while MiXion runs: it builds web apps, and restarts the plugins that have
changed. With --every-save, it uses each file as soon as it is saved, also one that is half finished.

To use MiXion from other machines, give a name and a certificate for it:
  bun mixion start --hostname hub.home.example.com --cert cert.pem --key key.pem
The encrypted ports are 7401 and 7421, unless --https-port and --hub-network-port say otherwise.`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: "string", default: "7400" },
    "hub-port": { type: "string", default: "7420" },
    data: { type: "string", default: join(ROOT, "data") },
    setup: { type: "boolean", default: false },
    dev: { type: "boolean", default: false },
    "every-save": { type: "boolean", default: false },
    replace: { type: "boolean", default: false },
    hostname: { type: "string" },
    cert: { type: "string" },
    key: { type: "string" },
    "https-port": { type: "string", default: "7401" },
    "hub-network-port": { type: "string", default: "7421" },
    name: { type: "string" },
  },
});

const [command, ...rest] = positionals;
try {
  if (command === "start") await (process.env.MIXION_STARTED ? start() : keepStarted());
  else if (command === "plugin" && rest[0] === "new" && rest[1]) newPlugin(rest[1]);
  else if (command === "plugin" && rest[0] === "add" && rest[1]) await installPlugin(rest[1]);
  else if (command === "plugin" && rest[0] === "approve" && rest[1]) approvePlugin(rest[1]);
  else if (command === "backup") await makeBackup(rest[0]);
  else if (command === "restore" && rest[0]) await restoreBackup(rest[0]);
  else {
    console.log(USAGE);
    process.exit(command ? 1 : 0);
  }
} catch (error) {
  const { code, message } = error as { code?: string; message: string };
  console.error(code === "EADDRINUSE" ? `Port ${values.port} is in use. Is MiXion running already?` : message);
  process.exit(1);
}

/**
 * Everything runs in a process below this one, so that it can be replaced by a new one, also
 * after MiXion itself has been updated.
 */
async function keepStarted(): Promise<never> {
  let args = process.argv.slice(2);
  // Ctrl+C reaches both processes, and this one waits until the other has stopped.
  process.on("SIGINT", () => {});
  while (true) {
    const child = Bun.spawn([process.execPath, import.meta.path, ...args], {
      // It stops when its input ends, also if this process is killed.
      stdio: ["pipe", "inherit", "inherit"],
      env: { ...process.env, MIXION_STARTED: "1" },
    });
    const end = () => void child.stdin.end();
    process.on("SIGTERM", end);
    const code = await child.exited;
    process.off("SIGTERM", end);
    if (code !== RESTART) process.exit(code);
    console.log("\nRestarting MiXion");
    args = args.filter((arg) => arg !== "--setup");
  }
}

async function start(): Promise<void> {
  const { hostname, cert, key, data, setup } = values;
  if ([hostname, cert, key].some(Boolean) && !(hostname && cert && key)) {
    throw new Error("--hostname, --cert and --key must be given together");
  }
  const follow = values["every-save"] ? "saves" : values.dev ? "commits" : undefined;
  const hubPort = values["hub-port"];
  const hubKey = randomBytes(32).toString("base64url");
  // A process of its own, so that a faulty plugin or Host cannot stop it.
  const hub = new Supervisor({
    name: "hub",
    command: [
      process.execPath,
      fileURLToPath(import.meta.resolve("@mixion/hub/main")),
      ...["--port", hubPort, "--data", data],
      ...(setup ? ["--setup"] : []),
      ...(hostname && cert && key
        ? ["--hostname", hostname, "--cert", cert, "--key", key, "--network-port", values["hub-network-port"]]
        : []),
    ],
    env: () => ({ MIXION_HOST_KEY: hubKey }),
    onStatus: (status, _, exitCode) => {
      if (status === "restarting" && exitCode === 2) process.exit(1); // The port is in use.
      if (status === "restarting") console.error("The hub stopped, and will be restarted");
    },
  });
  let isStopping = false;
  const stop = async (code = 0) => {
    if (isStopping) return;
    isStopping = true;
    await host?.stop();
    await hub.stop();
    process.exit(code);
  };
  let host: Host | undefined;
  process.on("SIGINT", () => stop());
  process.on("SIGTERM", () => stop());
  process.stdin.on("end", () => stop()).resume();

  host = await startHost({
    root: ROOT,
    onRestart: () => void stop(RESTART),
    data,
    hubUrl: `ws://127.0.0.1:${hubPort}`,
    hubKey,
    port: Number(values.port),
    ...(follow && { follow }),
    ...(hostname &&
      cert &&
      key && {
        network: {
          hostname,
          certFile: cert,
          keyFile: key,
          port: Number(values["https-port"]),
          hubUrl: `wss://${hostname}:${values["hub-network-port"]}`,
        },
      }),
  });
  console.log(`\nMiXion is running. Open ${host.url}`);
  if (follow) console.log(`It uses ${follow === "saves" ? "each file that is saved" : "new commits"} while it runs.`);
  if (host.networkUrl) console.log(`From other machines: ${host.networkUrl}`);
  console.log("");
}

function newPlugin(name: string): void {
  const folder = createPlugin(ROOT, name);
  console.log("Installing its dependencies");
  const result = Bun.spawnSync([process.execPath, "install"], { cwd: folder });
  if (result.exitCode !== 0) throw new Error(`bun install failed:\n${result.stderr}`);
  // Whoever makes a plugin has also approved it.
  const plugin = findPlugins(ROOT, console.error).find(({ id }) => id === name);
  if (plugin) new Approvals(values.data).approve(plugin);
  console.log(`Made ${relative(process.cwd(), folder)}. Start it with: bun mixion start`);
}

function approvePlugin(name: string): void {
  const plugin = findPlugins(ROOT, console.error).find(({ id }) => id === name);
  if (!plugin) throw new Error(`There is no plugin "${name}"`);
  if (!askAbout(plugin)) return;
  new Approvals(values.data).approve(plugin);
  console.log("Approved. It starts the next time you run: bun mixion start");
}

async function installPlugin(address: string): Promise<void> {
  const plugin = await addPlugin({ root: ROOT, address, name: values.name, approve: askAbout, log: console.log });
  if (!plugin) return console.log("It was not installed.");
  new Approvals(values.data).approve(plugin);
  console.log(`Installed in ${relative(process.cwd(), plugin.folder)}. It starts the next time you run: bun mixion start`);
}

async function makeBackup(given?: string): Promise<void> {
  const folder = resolve(given ?? join(ROOT, "backups", timeText()));
  console.log(`Copying ${values.data}`);
  for (const note of await backUp({ root: ROOT, data: values.data, folder })) console.log(`Note: ${note}`);
  console.log(`\nThe backup is in ${folder}`);
  console.log("It contains the keys of devices, and the passwords that plugins have. Keep it where nobody else can read it.");
  if (!given) console.log("It is on the same disk as MiXion. Copy it to another one, or give a folder there.");
  console.log(`To use it: bun mixion restore "${folder}"`);
}

async function restoreBackup(folder: string): Promise<void> {
  const ports = [Number(values.port), Number(values["hub-port"])];
  const options = { root: ROOT, data: values.data, folder: resolve(folder), replace: values.replace, ports };
  const notes = await restore(options);
  console.log(`Restored in ${resolve(values.data)}. Start MiXion with: bun mixion start`);
  console.log("On another machine, add --setup the first time, since this browser is not known there.");
  for (const note of notes) console.log(`Note: ${note}`);
}

function askAbout(plugin: Plugin): boolean {
  for (const line of describePlugin(plugin)) console.log(line);
  return confirm("Only approve plugins that you trust. Approve it?");
}
