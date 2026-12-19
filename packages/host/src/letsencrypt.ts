// A certificate from Let's Encrypt for a domain name, which every device trusts (DESIGN 12.6).
// Everything is in one folder:
//
//   server.crt, server.key   what the hub and the Host use
//   account.key              how Let's Encrypt knows us
//   letsencrypt.json         the names, and the port that the router sends port 80 to

import { createPrivateKey, X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { AcmeError, askForCertificate } from "./acme";
import { isPublicName, write } from "./certificate";
import { makeKey, makeRequest } from "./x509";

const SERVER = "https://acme-v02.api.letsencrypt.org/directory";
const TEST_SERVER = "https://acme-staging-v02.api.letsencrypt.org/directory";
const PATH = "/.well-known/acme-challenge/";

export interface LetsEncryptCertificate {
  names: string[];
  certFile: string;
  keyFile: string;
}

interface Settings {
  names: string[];
  /** Where the small server listens. */
  port: number;
  server: string;
}

const filesIn = (folder: string) => ({
  certFile: join(folder, "server.crt"),
  keyFile: join(folder, "server.key"),
  accountFile: join(folder, "account.key"),
  settingsFile: join(folder, "letsencrypt.json"),
});

export interface GetOptions {
  folder: string;
  names: string[];
  port: number;
  /** If the terms at this address are accepted. */
  agree: (terms: string) => boolean;
  /** Uses Let's Encrypt's test server, and keeps nothing. */
  isTest?: boolean;
  /** Another authority, for tests. */
  server?: string;
  pauseMs?: number;
}

/** Gets a certificate, which is used from the next start, and renewed from then on. */
export async function getCertificate(options: GetOptions): Promise<void> {
  const { folder, port, agree, isTest, pauseMs, server = isTest ? TEST_SERVER : SERVER } = options;
  const names = [...new Set(options.names.map((name) => name.toLowerCase()))];
  if (names.length === 0) throw new Error("Give the name that this computer has on the internet, such as mixion.example.com");
  for (const name of names) {
    if (!isPublicName(name)) throw new Error(`Let's Encrypt cannot give a certificate for "${name}" here. Give a name such as mixion.example.com`);
  }
  const { accountFile, settingsFile } = filesIn(folder);
  const hasAccount = existsSync(accountFile);
  const accountKey = hasAccount && !isTest ? readFileSync(accountFile, "utf8") : makeKey();
  const settings: Settings = { names, port, server };
  const pair = await ask(settings, accountKey, agree, pauseMs);
  if (isTest) return;
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  write(accountFile, accountKey);
  keep(folder, pair);
  write(settingsFile, `${JSON.stringify(settings, null, 2)}\n`); // Last, since it says that all of it is there.
}

/** Null if it is not used. */
export function letsEncryptCertificate(folder: string): LetsEncryptCertificate | null {
  const { certFile, keyFile, settingsFile } = filesIn(folder);
  if (!existsSync(settingsFile)) return null;
  return { names: readSettings(folder).names, certFile, keyFile };
}

/** Gets a new one if it is time for that, and says if it did. */
export async function renewCertificate(folder: string, { now = Date.now(), pauseMs }: { now?: number; pauseMs?: number } = {}): Promise<boolean> {
  const { certFile, accountFile } = filesIn(folder);
  if (lifeLeft(readFileSync(certFile, "utf8"), now) > 1 / 3) return false;
  // The terms were accepted when the first one was made.
  keep(folder, await ask(readSettings(folder), readFileSync(accountFile, "utf8"), () => true, pauseMs));
  return true;
}

/** It is no longer used or renewed. The files stay. Says if it was used. */
export function leaveLetsEncrypt(folder: string): boolean {
  const { settingsFile } = filesIn(folder);
  const isUsed = existsSync(settingsFile);
  rmSync(settingsFile, { force: true });
  return isUsed;
}

/** How much is left of the time that a certificate lasts, from 1 to 0, and less when it has ended. */
export function lifeLeft(certificate: string, now = Date.now()): number {
  const { validFrom, validTo } = new X509Certificate(certificate);
  const [from, until] = [Date.parse(validFrom), Date.parse(validTo)];
  return (until - now) / (until - from);
}

async function ask({ names, port, server }: Settings, accountKey: string, agree: (terms: string) => boolean, pauseMs?: number) {
  const answers = new Map<string, string>();
  const key = makeKey();
  // It can be reached from the internet, so it knows nothing else, and stops as soon as possible.
  const small = openSmallServer(port, answers);
  try {
    const cert = await askForCertificate({ server, names, accountKey, request: makeRequest(names, key), agree, answers, pauseMs });
    return { cert, key, names };
  } catch (error) {
    throw error instanceof AcmeError ? new Error(explain(error, port)) : error;
  } finally {
    await small.stop(true);
  }
}

function openSmallServer(port: number, answers: Map<string, string>) {
  try {
    return Bun.serve({
      port,
      hostname: "0.0.0.0",
      development: false,
      maxRequestBodySize: 0,
      idleTimeout: 10,
      fetch(request) {
        const { pathname } = new URL(request.url);
        const answer = pathname.startsWith(PATH) && answers.get(pathname.slice(PATH.length));
        return answer ? new Response(answer, { headers: { "content-type": "text/plain" } }) : new Response(null, { status: 404 });
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code !== "EADDRINUSE") throw error;
    throw new Error(`Port ${port} is in use by another program. Choose another one with --check-port, also in the router`);
  }
}

/** What a person can do about it. The details come from the authority. */
function explain({ kind, message }: AcmeError, port: number): string {
  const advice: Record<string, string> = {
    connection:
      `Let's Encrypt could not connect. See that the router sends port 80 from the internet to port ${port} on this computer, ` +
      "that the firewall of this computer lets Bun in, and that the router blocks no countries",
    dns: "The name must have an A record with the public address of your home, at whoever keeps your domain",
    unauthorized: "Something else than MiXion answered. See what has port 80 in the router, and that the name has no AAAA record",
    caa: "A CAA record of your domain only lets others make certificates",
  };
  return [advice[kind], message].filter(Boolean).join(".\n");
}

/** A certificate that is of no use never replaces one that works. */
function keep(folder: string, { cert, key, names }: { cert: string; key: string; names: string[] }): void {
  const { certFile, keyFile } = filesIn(folder);
  const made = new X509Certificate(cert);
  const isOurs = names.every((name) => made.checkHost(name)) && made.checkPrivateKey(createPrivateKey(key));
  if (!isOurs) throw new Error("The certificate that came is for another name or key");
  write(keyFile, key);
  write(certFile, cert);
}

function readSettings(folder: string): Settings {
  return JSON.parse(readFileSync(filesIn(folder).settingsFile, "utf8"));
}
