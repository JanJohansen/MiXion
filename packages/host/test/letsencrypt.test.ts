// A certificate from Let's Encrypt (DESIGN 12.6), with a pretended authority on this computer.

import { afterEach, beforeEach, expect, test } from "bun:test";
import { X509Certificate } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCertificate, letsEncryptCertificate, renewCertificate } from "../src";
import { leaveLetsEncrypt, lifeLeft } from "../src/letsencrypt";
import { answerTrust } from "../src/trust";
import { pretend } from "./authority";

const DAY = 24 * 60 * 60 * 1000;
const NAME = "mixion.example.com";
let folder: string;
let authority: ReturnType<typeof pretend>;
let port: number;

beforeEach(() => {
  folder = join(mkdtempSync(join(tmpdir(), "mixion-letsencrypt-")), "letsencrypt");
  port = freePort();
  authority = pretend(port);
});
afterEach(async () => {
  await authority.stop();
  rmSync(join(folder, ".."), { recursive: true, force: true });
});

const read = (file: string) => readFileSync(join(folder, file), "utf8");
const get = (more: Partial<Parameters<typeof getCertificate>[0]> = {}) =>
  getCertificate({ folder, names: [NAME], port, agree: () => true, server: authority.url, pauseMs: 1, ...more });

function freePort(): number {
  const server = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = server.port!;
  server.stop(true);
  return port;
}

test("it gets a certificate that clients trust, and the small server only knows the code", async () => {
  const terms: string[] = [];
  await get({ names: ["MIXION.example.com", NAME, "other.example.com"], agree: (at) => terms.push(at) > 0 });
  expect(terms).toEqual(["https://example.com/terms"]);
  const { names, certFile, keyFile } = letsEncryptCertificate(folder)!;
  expect(names).toEqual([NAME, "other.example.com"]);
  expect(authority.seen.length).toBe(10);
  expect(authority.seen.every(([, status]) => status === 404)).toBe(true);
  // It has stopped.
  expect(await fetch(`http://127.0.0.1:${port}`).then(() => "answers", () => "silent")).toBe("silent");

  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", tls: { cert: readFileSync(certFile, "utf8"), key: readFileSync(keyFile, "utf8") }, fetch: () => new Response("hello") });
  try {
    const options = { tls: { ca: authority.root, serverName: NAME }, headers: { host: NAME }, keepalive: false };
    expect(await (await fetch(`https://127.0.0.1:${server.port}`, options)).text()).toBe("hello");
  } finally {
    await server.stop(true);
  }
});

test("it is renewed when a third of its time is left, with the same account and another key", async () => {
  for (const days of [90, 45]) {
    authority.days = days;
    await get();
    const first = { cert: read("server.crt"), key: read("server.key") };
    const start = Date.parse(new X509Certificate(first.cert).validFrom);
    const orders = authority.orders;
    const renew = (day: number) => renewCertificate(folder, { now: start + day * DAY, pauseMs: 1 });
    expect(await renew((days * 2) / 3 - 1)).toBe(false);
    expect(authority.orders).toBe(orders);
    expect(await renew((days * 2) / 3 + 1)).toBe(true);
    expect(read("server.crt")).not.toBe(first.cert);
    expect(read("server.key")).not.toBe(first.key);
  }
  expect(authority.accounts.size).toBe(1);
});

test("the old certificate stays when there is no new one", async () => {
  await get();
  const files = () => ["server.crt", "server.key", "letsencrypt.json"].map(read);
  const before = files();
  const late = { now: Date.now() + 80 * DAY, pauseMs: 1 };
  authority.refuse = { type: "rateLimited", detail: "too many certificates" };
  await expect(renewCertificate(folder, late)).rejects.toThrow("too many certificates");
  authority.refuse = null;
  authority.wrongName = true;
  await expect(renewCertificate(folder, late)).rejects.toThrow("another name");
  await authority.stop();
  await expect(renewCertificate(folder, late)).rejects.toThrow("did not answer");
  expect(files()).toEqual(before);
});

test("a person is told what is wrong, and nothing is kept", async () => {
  await expect(get({ agree: () => false })).rejects.toThrow("not accepted");
  for (const [type, advice] of [["connection", `port ${port} on this computer`], ["dns", "A record"], ["caa", "CAA"], ["rateLimited", "detail"]]) {
    authority.refuse = { type: type!, detail: "the detail" };
    await expect(get()).rejects.toThrow(advice!);
    await expect(get()).rejects.toThrow("the detail");
  }
  authority.refuse = null;
  const other = Bun.serve({ port, hostname: "0.0.0.0", fetch: () => new Response("a router") });
  await expect(get()).rejects.toThrow("--check-port");
  await other.stop(true);
  for (const name of ["hub.lan", "mixion", "192.168.1.10", "*.example.com", "https://example.com", "computer.local"]) {
    await expect(get({ names: [name] })).rejects.toThrow("Give a name such as");
  }
  await expect(get({ names: [] })).rejects.toThrow("Give the name");
  expect(existsSync(folder)).toBe(false);
});

test("a code from somebody else is refused", async () => {
  // The router sends port 80 to another program.
  const other = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("a router") });
  const wrong = pretend(other.port!);
  try {
    await expect(get({ server: wrong.url })).rejects.toThrow('Something else than MiXion answered');
  } finally {
    await Promise.all([other.stop(true), wrong.stop()]);
  }
});

test("a test changes nothing, and a nonce that is refused is replaced", async () => {
  await get({ isTest: true });
  expect(authority.orders).toBe(1);
  expect(existsSync(folder)).toBe(false);
  authority.badNonces = 3;
  await get();
  expect(readdirSync(folder).sort()).toEqual(["account.key", "letsencrypt.json", "server.crt", "server.key"]);
  // A test later does not touch what is there.
  const before = read("server.crt");
  await get({ isTest: true, names: ["other.example.com"] });
  expect(read("server.crt")).toBe(before);
  expect(letsEncryptCertificate(folder)!.names).toEqual([NAME]);
  expect([leaveLetsEncrypt(folder), leaveLetsEncrypt(folder)]).toEqual([true, false]);
  expect(letsEncryptCertificate(folder)).toBeNull();
});

test("Administration is told when it ends, and if it is late", async () => {
  const told = async () => answerTrust("/certificate.json", { addresses: [], certFile: join(folder, "server.crt") })!.json();
  await get();
  const ends = new Date(new X509Certificate(read("server.crt")).validTo).toISOString();
  expect(await told()).toEqual({ addresses: [], fingerprint: null, ends, isLate: false });
  authority.days = 1.2; // It began a day ago.
  await get();
  expect(lifeLeft(read("server.crt"))).toBeLessThan(0.25);
  expect((await told()).isLate).toBe(true);
  expect(answerTrust("/certificate", { addresses: [], certFile: join(folder, "server.crt") })!.status).toBe(404);
});
