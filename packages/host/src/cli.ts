// bun mixion start                    starts the hub, the Host and all plugins
//   --dev                             uses changes to MiXion while it runs
// bun mixion plugin new <name>        makes a plugin from the template
// bun mixion plugin add <git url>     installs a plugin from another repository
// bun mixion plugin approve <name>    lets a plugin do what it asks for
// bun mixion certificate              lets tablets and phones at home use MiXion
//   --letsencrypt <name>              with a certificate that every device trusts
// bun mixion backup [folder]          copies everything that is stored
// bun mixion restore <folder>         puts it back
// bun mixion convert                  gives the data from an earlier version the names of this one

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type Host, type HostNetworkOptions, startHost } from "./host";
import { addPlugin } from "./add-plugin";
import { Approvals, describePlugin } from "./approvals";
import { backUp, restore, timeText } from "./backup";
import { lostAddresses, makeCertificate, ownCertificate, ownNames } from "./certificate";
import { convert, convertFlowFile, tryConvert } from "./convert";
import { getCertificate, leaveLetsEncrypt, renewCertificate } from "./letsencrypt";
import { certificateIn, letsEncryptFolder, ownFolder } from "./network";
import { createPlugin } from "./new-plugin";
import { findPlugins, type Plugin } from "./plugins";
import { Supervisor } from "./supervisor";
import { linesOf } from "./trust";

const ROOT = resolve(import.meta.dir, "../../..");
/** What a process ends with when an administrator has asked for a restart. */
const RESTART = 75;
const USAGE = `bun mixion start [--port 7400] [--hub-port 7420] [--data data] [--setup] [--dev] [--every-save]
bun mixion plugin new <name>
bun mixion plugin add <git url>[#version] [--name name]
bun mixion plugin approve <name>
bun mixion certificate [name or address]... [--new] [--data data]
bun mixion certificate --letsencrypt <name on the internet>... [--test] [--check-port 7480]
bun mixion backup [folder] [--data data]
bun mixion restore <folder> [--data data] [--replace]
bun mixion convert [--data data]
bun mixion convert --try <backup>
bun mixion convert <file with a flow.json>

convert is for data from before the names of version 6 of the hub's data. It makes a backup first. With
--try, it only tells what it would do with the data in a backup, and what you must look at yourself.

--setup gives a new setup code, for example if the administrator's browser has been lost.
--dev uses new commits while MiXion runs: it builds web apps, and restarts the plugins that have
changed. With --every-save, it uses each file as soon as it is saved, also one that is half finished.

To use MiXion from tablets and phones at home, open System in Administration, or run
"bun mixion certificate" once, for example on a computer without a screen. With --letsencrypt,
nothing is installed on them, but it needs a domain name, and port 80 sent to this computer. Use --test
first, which changes nothing. docs/userguides tells about both. With a certificate from somebody else, give its files and the name in it, or several with --hostname for each:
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
    try: { type: "string" },
    new: { type: "boolean", default: false },
    letsencrypt: { type: "boolean", default: false },
    test: { type: "boolean", default: false },
    "check-port": { type: "string", default: "7480" },
    hostname: { type: "string", multiple: true },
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
  else if (command === "certificate") await (values.letsencrypt ? fromLetsEncrypt(rest) : certificate(rest));
  else if (command === "backup") await makeBackup(rest[0]);
  else if (command === "restore" && rest[0]) await restoreBackup(rest[0]);
  else if (command === "convert" && rest[0]) convertFile(rest[0]);
  else if (command === "convert") await convertData();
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
  const { data, setup } = values;
  const network = networkOptions();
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
      ...(network
        ? [
            ...network.hostnames.flatMap((name) => ["--hostname", name]),
            ...["--cert", network.certFile, "--key", network.keyFile, "--network-port", String(network.hubPort)],
          ]
        : []),
    ],
    env: () => ({ MIXION_HOST_KEY: hubKey }),
    onStatus: (status, _, exitCode) => {
      if (status === "restarting" && exitCode === 2) process.exit(1); // The port is in use, or the data is from an earlier version.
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
    ...(network && { network }),
    isCertificateGiven: Boolean(values.cert),
    networkPorts: { port: Number(values["https-port"]), hubPort: Number(values["hub-network-port"]) },
  });
  console.log(`\nMiXion is running. Open ${host.url}`);
  if (follow) console.log(`It uses ${follow === "saves" ? "each file that is saved" : "new commits"} while it runs.`);
  if (host.networkUrl) console.log(`From other machines: ${host.networkUrl}`);
  if (network?.rootFile) {
    console.log(`A new tablet or phone begins at ${host.networkUrl}/certificate`);
    keepRenewed(async () => void ownCertificate(ownFolder(values.data)));
  } else if (network && !values.cert) {
    keepRenewed(async () => {
      if (await renewCertificate(letsEncryptFolder(values.data))) console.log("There is a new certificate from Let's Encrypt, which is used within an hour.");
    });
  }
  for (const address of lostAddresses(network?.rootFile ? network.hostnames : [])) {
    console.error(`This computer no longer has the address ${address}. Run "bun mixion certificate" again, and restart`);
  }
  console.log("");
}

/** Also at the start, since MiXion may have been off for a while. The hub and the Host see by themselves when there is a new one. */
function keepRenewed(renew: () => Promise<void>): void {
  const tryIt = () =>
    renew().catch((error: Error) => console.error(`The certificate could not be renewed. MiXion tries again in 12 hours.\n${error.message}`));
  void tryIt();
  setInterval(tryIt, 12 * 60 * 60 * 1000);
}

/** A certificate that is given comes first, then the one from Let's Encrypt, and then MiXion's own. */
function networkOptions(): HostNetworkOptions | null {
  const { hostname: hostnames, cert, key } = values;
  const ports = { port: Number(values["https-port"]), hubPort: Number(values["hub-network-port"]) };
  if (hostnames && cert && key) return { hostnames, certFile: cert, keyFile: key, ...ports };
  if (hostnames || cert || key) throw new Error("--hostname, --cert and --key must be given together");
  try {
    const used = certificateIn(values.data);
    return used && { hostnames: used.names, certFile: used.certFile, keyFile: used.keyFile, rootFile: used.rootFile, ...ports };
  } catch (error) {
    // The home must still work on this computer.
    console.error(`Other machines cannot use MiXion, since its certificate cannot be used: ${(error as Error).message}`);
    return null;
  }
}

async function fromLetsEncrypt(names: string[]): Promise<void> {
  const port = Number(values["check-port"]);
  const agree = (terms: string) => {
    if (values.test) return true; // Its certificates are of no use to anybody.
    console.log(`Let's Encrypt has terms: ${terms}`);
    return confirm("Do you accept them?");
  };
  if (names.length > 0) console.log(`Let's Encrypt now connects to port 80 of ${names.join(" and ")}, which must reach port ${port} here.`);
  await getCertificate({ folder: letsEncryptFolder(values.data), names, port, agree, isTest: values.test });
  if (values.test) {
    console.log("\nThe test went well, and nothing was changed. Run the same without --test to get the real certificate.");
    return;
  }
  const address = `https://${names[0]!.toLowerCase()}:${values["https-port"]}`;
  console.log("\nMiXion has the certificate, and renews it by itself. Port 80 must stay as it is in the router.\n");
  console.log("1. See that the router gives the name the address of this computer, for devices at home.");
  console.log(`2. Restart MiXion. Other devices then open ${address}, and need no file.`);
  console.log(`   If Windows asks, let Bun use private networks. The ports are ${values["https-port"]} and ${values["hub-network-port"]}.`);
  console.log("\nEach browser must still be approved in Administration, also those that used another address before.");
}

async function certificate(given: string[]): Promise<void> {
  if (values.test) throw new Error("--test is for --letsencrypt");
  const names = given.length > 0 ? given : await ownNames();
  const own = makeCertificate({ folder: ownFolder(values.data), names, isNew: values.new });
  const port = values["https-port"];
  console.log(`Made a certificate for ${own.names.join(" and ")}.\n`);
  if (leaveLetsEncrypt(letsEncryptFolder(values.data))) {
    console.log("It is used instead of the one from Let's Encrypt. Port 80 can be closed in the router.\n");
  }
  console.log(`1. Restart MiXion. It can then be used from other machines, at https://${own.names[0]}:${port}`);
  console.log(`   If Windows asks, let Bun use private networks. The ports are ${port} and ${values["hub-network-port"]}.`);
  console.log("2. Reserve the address for this computer in your router, so that it stays the same.");
  console.log(`3. Open https://${own.names[0]}:${port}/certificate once on each tablet and phone, and follow it.`);
  console.log("   It warns the first time. Compare this fingerprint with the one that the tablet shows:");
  console.log(`\n${linesOf(own.fingerprint)}\n`);
  console.log("Each browser must still be approved in Administration.");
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
  console.log("It contains the keys of clients, and the passwords that plugins have. Keep it where nobody else can read it.");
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

async function convertData(): Promise<void> {
  const folder = join(ROOT, "backups", `${timeText()}-before-convert`);
  const ports = [Number(values.port), Number(values["hub-port"])];
  const trial = values.try === undefined ? undefined : resolve(values.try);
  const { isChanged, notes, old } = trial
    ? await tryConvert(trial)
    : await convert({ root: ROOT, data: values.data, backup: folder, ports });
  if (!isChanged) return console.log("Everything has the new names already, so nothing was changed.");
  if (trial) console.log(`The data in ${trial} can be converted. Nothing was changed.`);
  else {
    console.log(`Converted ${resolve(values.data)}. Start MiXion with: bun mixion start`);
    console.log(`The backup from before is in ${folder}`);
    if (old) {
      console.log(`The data folder from before is in ${old}. Remove it when MiXion works as it should.`);
      console.log("Both have keys and passwords. Keep them where nobody else can read them.");
    }
  }
  tellNotes(notes);
}

/** The file from before is kept beside the new one. */
function convertFile(path: string): void {
  const text = readFileSync(path, "utf8");
  const { file, notes } = convertFlowFile(parseJson(path, text));
  const kept = `${path}.before-convert`;
  if (existsSync(kept)) throw new Error(`${kept} exists already. Move it first`);
  writeFileSync(kept, text);
  writeFileSync(path, `${JSON.stringify(file, null, 2)}\n`);
  console.log(`Converted ${path}. The file from before is ${kept}`);
  tellNotes(notes);
}

function parseJson(path: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${path} is not a file with a flow`);
  }
}

function tellNotes(notes: string[]): void {
  if (notes.length === 0) return console.log("\nThere is nothing that you must look at yourself.");
  console.log(`\nLook at ${notes.length === 1 ? "this" : `these ${notes.length} things`} yourself:`);
  for (const note of notes) console.log(`- ${note}`);
}

function askAbout(plugin: Plugin): boolean {
  for (const line of describePlugin(plugin)) console.log(line);
  return confirm("Only approve plugins that you trust. Approve it?");
}
