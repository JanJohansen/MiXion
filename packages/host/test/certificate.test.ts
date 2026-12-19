// MiXion's own certificate (DESIGN 12.6).

import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, X509Certificate } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NOTHING } from "@mixion/core";
import { startHub } from "@mixion/hub";
import { makeCertificate, ownCertificate, startHost } from "../src";
import { lostAddresses, ownNames } from "../src/certificate";
import { linesOf } from "../src/trust";
import { makeServerCertificate } from "../src/x509";

const DAY = 24 * 60 * 60 * 1000;
let root: string;
let folder: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mixion-certificate-"));
  folder = join(root, "data", "certificate");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const read = (file: string) => readFileSync(file, "utf8");

/** What a client that trusts this root, and nothing else, says about a server. */
async function ask(url: string, ca: string, headers: Record<string, string> = {}) {
  try {
    const response = await fetch(url, { tls: { ca }, headers, keepalive: false });
    return { status: response.status, text: await response.text() };
  } catch (error) {
    return { status: 0, text: String((error as { code?: string }).code ?? error) };
  }
}

function serve({ certFile, keyFile }: { certFile: string; keyFile: string }) {
  return Bun.serve({ port: 0, hostname: "127.0.0.1", tls: { cert: read(certFile), key: read(keyFile) }, fetch: () => new Response("hello") });
}

test("a client that has the file trusts the names and the addresses, and no others", async () => {
  const own = makeCertificate({ folder, names: ["LOCALHOST", "127.0.0.1", "127.0.0.1"] });
  expect(own.names).toEqual(["localhost", "127.0.0.1"]);
  const server = serve(own);
  const other = makeCertificate({ folder: join(root, "other"), names: ["localhost"] });
  const wrong = makeCertificate({ folder, names: ["mixion.local"] });
  const elsewhere = serve(wrong);
  try {
    const ca = read(own.rootFile);
    expect(await ask(`https://localhost:${server.port}`, ca)).toEqual({ status: 200, text: "hello" });
    expect(await ask(`https://127.0.0.1:${server.port}`, ca)).toEqual({ status: 200, text: "hello" });
    // Without the file, with another one, and with another name.
    expect((await ask(`https://localhost:${server.port}`, read(other.rootFile))).status).toBe(0);
    expect((await ask(`https://localhost:${elsewhere.port}`, ca)).text).toContain("ALTNAME");
  } finally {
    await Promise.all([server.stop(true), elsewhere.stop(true)]);
  }
});

test("the root stays the same until somebody asks for a new one", () => {
  const first = makeCertificate({ folder, names: ["192.168.1.10"] });
  const server = read(first.certFile);
  const second = makeCertificate({ folder, names: ["192.168.1.11", "hub.lan"] });
  expect(second.fingerprint).toBe(first.fingerprint);
  expect(read(second.certFile)).not.toBe(server);
  expect(new X509Certificate(read(second.certFile)).subjectAltName).toBe("IP Address:192.168.1.11, DNS:hub.lan");

  // A name on the internet was not in the list when the root was made.
  expect(() => makeCertificate({ folder, names: ["hub.example.com", "notlan"] })).toThrow("not for hub.example.com and notlan");
  expect(ownCertificate(folder)?.names).toEqual(["192.168.1.11", "hub.lan"]);
  const third = makeCertificate({ folder, names: ["hub.example.com"], isNew: true });
  expect(third.fingerprint).not.toBe(first.fingerprint);
  expect(makeCertificate({ folder, names: ["a.hub.example.com", "10.0.0.2"] }).fingerprint).toBe(third.fingerprint);
  expect(() => makeCertificate({ folder, names: ["example.com"] })).toThrow("--new");
});

test("the root cannot be used for a name on the internet, also by somebody who has its key", async () => {
  const own = makeCertificate({ folder, names: ["localhost"] });
  const key = read(join(folder, "root.key"));
  const ca = read(own.rootFile);
  const issuer = new X509Certificate(ca).subject.replace("CN=", "");
  const period = { from: new Date(Date.now() - DAY), until: new Date(Date.now() + DAY) };
  const status = async (name: string) => {
    const pair = makeServerCertificate({ names: [name], root: { cert: ca, key }, issuer, ...period });
    const server = Bun.serve({ port: 0, hostname: "127.0.0.1", tls: pair, fetch: () => new Response("hello") });
    try {
      const options = { tls: { ca, serverName: name }, keepalive: false, headers: { host: name } };
      return await fetch(`https://127.0.0.1:${server.port}`, options).then(({ status }) => status, ({ code }) => code);
    } finally {
      await server.stop(true);
    }
  };
  expect(await status("tablet.lan")).toBe(200);
  expect(await status("bank.example.com")).toBe("PERMITTED_VIOLATION");
});

test("the certificates say what they may be used for", () => {
  const own = makeCertificate({ folder, names: ["192.168.1.10"] });
  const [authority, server] = [own.rootFile, own.certFile].map((file) => new X509Certificate(read(file)));
  expect([authority!.ca, server!.ca]).toEqual([true, false]);
  expect(server!.checkIssued(authority!)).toBe(true);
  expect(server!.verify(authority!.publicKey)).toBe(true);
  expect(authority!.subject).toStartWith("CN=MiXion on ");
  // Only for servers, also the root: 1.3.6.1.5.5.7.3.1.
  for (const { keyUsage } of [authority!, server!]) expect(keyUsage).toEqual(["1.3.6.1.5.5.7.3.1"]);
  // What a person compares is the fingerprint of the file as it is.
  const sum = createHash("sha256").update(authority!.raw).digest("hex").toUpperCase();
  expect(own.fingerprint.replaceAll(":", "")).toBe(sum);
  expect(linesOf(own.fingerprint).replace(/\s/g, "")).toBe(sum);
});

test("the one for the servers is renewed in time, and the root is not", () => {
  const start = Date.parse("2026-01-31T12:00:00Z");
  expect(ownCertificate(folder, start)).toBeNull();
  const own = makeCertificate({ folder, names: ["192.168.1.10"], now: start });
  const first = read(own.certFile);
  const validTo = () => Date.parse(new X509Certificate(read(own.certFile)).validTo);
  expect(validTo()).toBe(start + 90 * DAY);
  ownCertificate(folder, start + 59 * DAY);
  expect(read(own.certFile)).toBe(first);
  expect(ownCertificate(folder, start + 61 * DAY)!.fingerprint).toBe(own.fingerprint);
  expect(validTo()).toBe(start + 151 * DAY);
  // Somebody has removed a file.
  rmSync(own.keyFile);
  ownCertificate(folder, start + 61 * DAY);
  expect(existsSync(own.keyFile)).toBe(true);
  // It never lasts longer than the root.
  ownCertificate(folder, start + 3600 * DAY);
  expect(validTo()).toBe(start + 3650 * DAY);
});

test("names that cannot be in a certificate are refused, and this computer has some", async () => {
  for (const name of ["https://hub.lan", "hub.lan:7401", "300.1.1.1", "fe80::1", "a b", "-a.lan", ""]) {
    expect(() => makeCertificate({ folder, names: [name] })).toThrow("is not a name");
  }
  expect(() => makeCertificate({ folder, names: [] })).toThrow("network");
  expect(existsSync(folder)).toBe(false);
  expect(lostAddresses(["127.0.0.1", "192.0.2.77", "hub.lan"])).toEqual(["192.0.2.77"]);
  const names = await ownNames();
  expect(lostAddresses(names)).toEqual([]);
  if (names.length > 0) expect(makeCertificate({ folder, names }).names).toEqual(names);
});

test("the hub and the Host use it with each of its names, and a tablet can get the file", async () => {
  const own = makeCertificate({ folder, names: ["127.0.0.1", "localhost"] });
  const { names: hostnames, certFile, keyFile, rootFile } = own;
  const key = "the key of the Host";
  const hub = startHub({
    port: 0,
    trusted: [{ uid: "host", key, permissions: { ...NOTHING, share: ["mixion.Host", "Plugins", "Network"], admin: true } }],
    network: { hostnames, certFile, keyFile, port: 0 },
  });
  const hubPort = Number(new URL(hub.networkUrl!).port);
  const network = { hostnames, certFile, keyFile, rootFile, port: 0, hubPort };
  const host = await startHost({ root, data: join(root, "data"), hubUrl: hub.url, hubKey: key, port: 0, network, log: () => {} });
  const port = new URL(host.networkUrl!).port;
  const ca = read(rootFile);
  try {
    for (const name of hostnames) {
      const { text } = await ask(`https://${name}:${port}/mixion.json`, ca);
      const address = JSON.parse(text).hub;
      expect(address).toBe(`wss://${name}:${hubPort}`);
      expect((await ask(address.replace("wss", "https"), ca, { origin: `https://${name}:${port}` })).status).toBe(200);
    }
    // A page with another name gets an address that the hub has.
    expect(JSON.parse((await ask(`https://localhost:${port}/mixion.json`, ca, { host: "x.lan" })).text).hub).toBe(`wss://127.0.0.1:${hubPort}`);

    const file = await ask(`https://localhost:${port}/certificate/MiXion.crt`, ca);
    expect(file.text).toBe(ca);
    const page = await ask(`https://localhost:${port}/certificate`, ca);
    expect(page.text).toContain(linesOf(own.fingerprint));
    // A browser wants this type for a service worker, which tells whether it trusts the certificate.
    const probe = await fetch(`${host.url}/trusted.js`);
    expect([probe.status, probe.headers.get("content-type")]).toEqual([200, "text/javascript; charset=utf-8"]);
    // Administration shows the same on the computer itself.
    const told = await (await fetch(`${host.url}/certificate.json`)).json();
    expect(told).toEqual({ addresses: [`https://127.0.0.1:${port}`, `https://localhost:${port}`], fingerprint: own.fingerprint });
    expect(told.addresses[0]).toBe(host.networkUrl);
    // The keys are in the same folder, and are not served.
    for (const path of ["root.key", "server.key", "../root.key", "certificate.json"]) {
      expect((await ask(`https://localhost:${port}/certificate/${path}`, ca)).text).not.toContain("KEY");
    }
  } finally {
    await host.stop();
    await hub.stop();
  }
}, 20_000);

test("without a certificate of its own, there is no file", async () => {
  const hub = startHub({ port: 0 });
  const host = await startHost({ root, data: join(root, "data"), hubUrl: hub.url, hubKey: "x", port: 0, log: () => {} });
  try {
    expect(host.networkUrl).toBeNull();
    expect(await (await fetch(`${host.url}/certificate.json`)).json()).toEqual({ addresses: [], fingerprint: null });
    expect((await fetch(`${host.url}/certificate`)).status).toBe(404);
  } finally {
    await host.stop();
    await hub.stop();
  }
});

test("a program that trusts the file can connect to the hub", async () => {
  const own = makeCertificate({ folder, names: ["127.0.0.1"] });
  const { names: hostnames, certFile, keyFile } = own;
  const hub = startHub({ port: 0, network: { hostnames, certFile, keyFile, port: 0 } });
  const program = `
    import { createHub, memoryKey } from "@mixion/sdk";
    const hub = createHub({ url: ${JSON.stringify(hub.networkUrl)}, uid: "program", keys: memoryKey() });
    const end = Date.now() + 5000;
    while (hub.status !== "waiting" && Date.now() < end) await Bun.sleep(20);
    console.log(hub.status);
    process.exit(0);`;
  const run = async (env: Record<string, string>) => {
    const child = Bun.spawn([process.execPath, "-e", program], { cwd: import.meta.dir, env: { ...process.env, ...env }, stdout: "pipe", stderr: "ignore" });
    return (await new Response(child.stdout).text()).trim();
  };
  try {
    const [trusted, stranger] = await Promise.all([run({ NODE_EXTRA_CA_CERTS: own.rootFile }), run({ NODE_EXTRA_CA_CERTS: "" })]);
    expect(trusted).toBe("waiting");
    expect(stranger).not.toBe("waiting");
  } finally {
    await hub.stop();
  }
}, 20_000);
