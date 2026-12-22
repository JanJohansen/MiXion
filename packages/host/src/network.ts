// Who else than this computer can use MiXion: which certificate is used, and the object that
// Administration changes it with (DESIGN 12.6).

import { createServer } from "node:net";
import { join } from "node:path";
import { MixionError } from "@mixion/core";
import type { Hub } from "@mixion/sdk";
import { lostAddresses, makeCertificate, namesOf, OutsideError, ownCertificate, ownNames, turnOff } from "./certificate";
import { leaveLetsEncrypt, letsEncryptCertificate } from "./letsencrypt";

export interface UsedCertificate {
  kind: "own" | "letsencrypt";
  names: string[];
  certFile: string;
  keyFile: string;
  /** Only of MiXion's own. */
  rootFile?: string;
  fingerprint?: string;
}

export interface NetworkPorts {
  port: number;
  hubPort: number;
}

export const ownFolder = (data: string) => join(data, "certificate");
export const letsEncryptFolder = (data: string) => join(data, "letsencrypt");

/** The one that is used from the next start. The one from Let's Encrypt comes before MiXion's own. */
export function certificateIn(data: string): UsedCertificate | null {
  const known = letsEncryptCertificate(letsEncryptFolder(data));
  if (known) return { kind: "letsencrypt", ...known };
  const own = ownCertificate(ownFolder(data));
  return own && { kind: "own", ...own };
}

export interface NetworkOptions {
  data: string;
  /** Whether other machines can reach MiXion now, and if the files were given at the start. */
  isOpen: boolean;
  isGiven: boolean;
  ports: NetworkPorts;
  log: (text: string) => void;
}

/** How often to see if the computer has got another address. */
const LOOK_MS = 10 * 60 * 1000;

/** Shares `host/network`. Returns what stops it. */
export async function shareNetwork(hub: Hub, { data, isOpen, isGiven, ports, log }: NetworkOptions): Promise<() => void> {
  const read = () => {
    try {
      return certificateIn(data);
    } catch {
      return null; // The start has told why.
    }
  };
  const idOf = (used: UsedCertificate | null) => JSON.stringify(used && [used.kind, used.names, used.fingerprint]);
  const used = isOpen && !isGiven ? read() : null;
  const { outs, calls } = await hub.share("Network@1", { key: "network", name: "Network" });

  const tell = async () => {
    outs.certificate.set(isGiven ? "files" : (used?.kind ?? "none"));
    outs.names.set(namesOf(ownFolder(data)));
    outs.suggested.set(await ownNames());
    outs.lost.set(used?.kind === "own" ? lostAddresses(used.names) : []);
    outs.needsRestart.set(!isGiven && idOf(read()) !== idOf(used));
  };
  const refuseIfGiven = () => {
    if (isGiven) throw new MixionError("denied", "MiXion was started with a certificate from somewhere else. Start it without --cert first");
  };

  calls.allow.handle(async ({ names, isNew }, { by }) => {
    refuseIfGiven();
    // MiXion would otherwise not start again.
    if (!isOpen) for (const port of [ports.port, ports.hubPort]) await checkPort(port);
    try {
      makeCertificate({ folder: ownFolder(data), names, isNew });
    } catch (error) {
      if (error instanceof OutsideError) return { outside: error.names };
      throw new MixionError("invalid_value", (error as Error).message);
    }
    leaveLetsEncrypt(letsEncryptFolder(data));
    log(`${by.client} lets other devices use MiXion, at ${names.join(" and ")}`);
    await tell();
    return { outside: [] };
  });
  calls.close.handle(async (_, { by }) => {
    refuseIfGiven();
    turnOff(ownFolder(data));
    leaveLetsEncrypt(letsEncryptFolder(data));
    log(`${by.client} closes MiXion to other devices`);
    await tell();
  });

  await tell();
  const timer = setInterval(() => void tell().catch(() => {}), LOOK_MS);
  return () => clearInterval(timer);
}

function checkPort(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", () => reject(new MixionError("denied", `Port ${port} is used by another program on this computer`)));
    server.listen({ port, host: "0.0.0.0", exclusive: true }, () => server.close(() => resolve()));
  });
}
