// MiXion's own certificate, which tablets trust after the file of its root has been installed on
// them (DESIGN 12.6). Everything is in one folder:
//
//   root.crt, root.key       the file for the tablets, and what signs the next one
//   server.crt, server.key   what the hub and the Host use
//   certificate.json         the names, and what else the root may be used for

import { X509Certificate } from "node:crypto";
import { createSocket } from "node:dgram";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isIPv4 } from "node:net";
import { hostname, networkInterfaces } from "node:os";
import { join } from "node:path";
import { isAllowed, makeRoot, makeServerCertificate, type Pair } from "./x509";

export interface OwnCertificate {
  /** The names and addresses of this computer. The first is the one to tell people. */
  names: string[];
  certFile: string;
  keyFile: string;
  /** The file for the tablets. */
  rootFile: string;
  /** Of the root. Devices show it as pairs of digits, so that people can compare it. */
  fingerprint: string;
}

interface Settings {
  names: string[];
  /** Names that the root may be used for, besides those that are private in every home. */
  others: string[];
  /** Nobody else may use MiXion now. The root is kept for later. */
  isOff?: boolean;
}

/** The file that is installed on tablets cannot be used for these names. */
export class OutsideError extends Error {
  constructor(readonly names: string[]) {
    super(`The file that is installed on tablets is not for ${names.join(" and ")}. Add --new to make another one, and install that on all of them`);
  }
}

const DAY = 24 * 60 * 60 * 1000;
const ROOT_DAYS = 3650;
const SERVER_DAYS = 90;
const RENEW_DAYS = 30;

/** No name on the internet ends with these. */
const PRIVATE = ["local", "lan", "home", "internal", "home.arpa"];

const filesIn = (folder: string) => ({
  certFile: join(folder, "server.crt"),
  keyFile: join(folder, "server.key"),
  rootFile: join(folder, "root.crt"),
  rootKeyFile: join(folder, "root.key"),
  settingsFile: join(folder, "certificate.json"),
});

export interface MakeOptions {
  folder: string;
  names: string[];
  /** Makes a new root too, which must be installed on all tablets again. */
  isNew?: boolean;
  now?: number;
}

/** Keeps the root if there is one, so that tablets need nothing new. */
export function makeCertificate({ folder, names: given, isNew, now = Date.now() }: MakeOptions): OwnCertificate {
  const names = [...new Set(given.map((name) => name.toLowerCase()))];
  for (const name of names) {
    if (!isName(name)) throw new Error(`"${name}" is not a name or an IPv4 address. Leave out https:// and the port`);
  }
  if (names.length === 0) throw new Error("This computer does not seem to be on a network. Give its address or name");
  const { rootFile, rootKeyFile, settingsFile } = filesIn(folder);

  if (isNew || !existsSync(settingsFile)) {
    const others = names.filter((name) => !isAllowed(PRIVATE, name));
    const period = { from: new Date(now - DAY), until: new Date(now + ROOT_DAYS * DAY) };
    const root = makeRoot({ name: `MiXion on ${hostname().replace(/[^\w.-]/g, "-")}`, allowed: [...PRIVATE, ...others], ...period });
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    write(rootKeyFile, root.key);
    write(rootFile, root.cert);
    write(settingsFile, jsonOf({ names, others }));
  } else {
    const { others } = readSettings(folder);
    const outside = names.filter((name) => !isAllowed([...PRIVATE, ...others], name));
    if (outside.length > 0) throw new OutsideError(outside);
    write(settingsFile, jsonOf({ names, others }));
  }
  renew(folder, now);
  return describe(folder);
}

/** Null if nobody has made one, or if it is turned off. Makes a new one for the servers when the old one is about to end. */
export function ownCertificate(folder: string, now = Date.now()): OwnCertificate | null {
  const { certFile, keyFile, settingsFile } = filesIn(folder);
  if (!existsSync(settingsFile) || readSettings(folder).isOff) return null;
  const isMissing = !existsSync(certFile) || !existsSync(keyFile);
  if (isMissing || endOf(certFile) - now < RENEW_DAYS * DAY) renew(folder, now);
  return describe(folder);
}

/** Those that it was made for, also if it is turned off. */
export function namesOf(folder: string): string[] {
  return existsSync(filesIn(folder).settingsFile) ? readSettings(folder).names : [];
}

/** Not used from the next start. What tablets have installed still works if it is turned on again. */
export function turnOff(folder: string): void {
  const { settingsFile } = filesIn(folder);
  if (existsSync(settingsFile)) write(settingsFile, jsonOf({ ...readSettings(folder), isOff: true }));
}

/** The address that this computer has on the network, and its name there. */
export async function ownNames(): Promise<string[]> {
  const name = `${hostname().toLowerCase()}.local`;
  return [await ownAddress(), isName(name) ? name : null].filter((name) => name !== null);
}

/** Addresses in the certificate that this computer no longer has. */
export function lostAddresses(names: string[]): string[] {
  const current = Object.values(networkInterfaces()).flatMap((all) => all ?? []);
  return names.filter((name) => isIPv4(name) && !current.some(({ address }) => address === name));
}

/** "AB:CD:…", as devices show it. */
export function fingerprintOf(certificate: string): string {
  return new X509Certificate(certificate).fingerprint256;
}

function describe(folder: string): OwnCertificate {
  const { certFile, keyFile, rootFile } = filesIn(folder);
  const fingerprint = fingerprintOf(readFileSync(rootFile, "utf8"));
  return { names: readSettings(folder).names, certFile, keyFile, rootFile, fingerprint };
}

function renew(folder: string, now: number): void {
  const { certFile, keyFile, rootFile, rootKeyFile } = filesIn(folder);
  const root: Pair = { cert: readFileSync(rootFile, "utf8"), key: readFileSync(rootKeyFile, "utf8") };
  const issuer = new X509Certificate(root.cert).subject.replace(/^CN=/, "");
  // A day ago, since the clock of a tablet may be late.
  const until = Math.min(now + SERVER_DAYS * DAY, endOf(rootFile));
  const { names } = readSettings(folder);
  const pair = makeServerCertificate({ names, root, issuer, from: new Date(now - DAY), until: new Date(until) });
  write(keyFile, pair.key);
  write(certFile, pair.cert);
}

function endOf(file: string): number {
  return Date.parse(new X509Certificate(readFileSync(file, "utf8")).validTo);
}

function readSettings(folder: string): Settings {
  return JSON.parse(readFileSync(filesIn(folder).settingsFile, "utf8"));
}

function jsonOf(settings: Settings): string {
  return `${JSON.stringify(settings, null, 2)}\n`;
}

/** Nobody reads a file that is half written. */
export function write(file: string, content: string): void {
  writeFileSync(`${file}.new`, content, { mode: 0o600 });
  renameSync(`${file}.new`, file);
}

/** If others than those at home could find it. */
export function isPublicName(name: string): boolean {
  return isName(name) && name.includes(".") && !isIPv4(name) && !isAllowed(PRIVATE, name);
}

function isName(name: string): boolean {
  if (/^[\d.]+$/.test(name)) return isIPv4(name);
  return name.length <= 253 && name.split(".").every((part) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(part));
}

/**
 * A computer can have many addresses, such as those for virtual machines. This is the one that it
 * would use to reach others. Nothing is sent.
 */
function ownAddress(): Promise<string | null> {
  return new Promise((done) => {
    const socket = createSocket("udp4");
    const finish = (address: string | null) => {
      socket.close();
      done(address);
    };
    socket.once("error", () => finish(null));
    socket.connect(53, "192.0.2.1", () => finish(socket.address().address)); // An address for examples.
  });
}
