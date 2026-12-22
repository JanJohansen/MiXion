// Letting other devices use MiXion, from Administration (DESIGN 12.6).

import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { NOTHING } from "@mixion/core";
import { createHub, memoryKey } from "@mixion/sdk";
import { certificateIn, makeCertificate } from "../src";
import { cleanUp, host, prepare, root, server, start, until, user } from "./setup";

beforeEach(prepare);
afterEach(cleanUp);

const data = () => join(root, "data");
const free = { networkPorts: { port: 0, hubPort: 0 } };
/** What the object tells. */
function follow() {
  const network = user.object("host/network", "Network@1");
  const state: Record<string, any> = {};
  for (const name of ["certificate", "names", "suggested", "lost", "needsRestart"] as const) {
    network.port(`outs.${name}`).subscribe((value) => (state[name] = value));
  }
  return { ...network, calls: network.calls, state };
}

test("an administrator lets other devices in, changes the names, and closes it again", async () => {
  await start(free);
  const { calls, state } = follow();
  await until(() => state.certificate === "none" && state.suggested);
  expect(state).toMatchObject({ names: [], lost: [], needsRestart: false });

  expect(await calls.allow({ names: ["127.0.0.1", "Tablet.lan"] })).toEqual({ outside: [] });
  await until(() => state.needsRestart);
  expect(state.names).toEqual(["127.0.0.1", "tablet.lan"]);
  const first = certificateIn(data())!;
  expect(first).toMatchObject({ kind: "own", names: ["127.0.0.1", "tablet.lan"] });
  // It is used from the next start.
  expect(state.certificate).toBe("none");

  // The file that is installed is not for this name, so a person must decide.
  expect(await calls.allow({ names: ["hub.example.com"] })).toEqual({ outside: ["hub.example.com"] });
  expect(certificateIn(data())).toEqual(first);
  expect(await calls.allow({ names: ["hub.example.com"], isNew: true })).toEqual({ outside: [] });
  const second = certificateIn(data())!;
  expect(second.fingerprint).not.toBe(first.fingerprint);

  await calls.close();
  await until(() => !state.needsRestart);
  expect(certificateIn(data())).toBeNull();
  // Those that have the file need nothing new.
  await calls.allow({ names: ["hub.example.com"] });
  expect(certificateIn(data())!.fingerprint).toBe(second.fingerprint);
}, 20_000);

test("it tells what is used now, and which address the computer has lost", async () => {
  const { names: hostnames, certFile, keyFile, rootFile } = makeCertificate({ folder: join(data(), "certificate"), names: ["127.0.0.1", "192.0.2.77"] });
  await start({ ...free, network: { hostnames, certFile, keyFile, rootFile, port: 0, hubPort: 1 } });
  const { calls, state } = follow();
  await until(() => state.certificate === "own" && state.lost?.length > 0);
  expect(state).toMatchObject({ names: hostnames, lost: ["192.0.2.77"], needsRestart: false });
  expect(host!.networkUrl).toStartWith("https://127.0.0.1:");
  await calls.allow({ names: hostnames });
  expect(state.needsRestart).toBe(false); // The same as before.
  await calls.close();
  await until(() => state.needsRestart);
}, 20_000);

test("wrong names and ports that are in use are refused before anything is made", async () => {
  const other = createServer();
  const port = await new Promise<number>((done) => other.listen(0, "0.0.0.0", () => done((other.address() as { port: number }).port)));
  await start({ networkPorts: { port, hubPort: 0 } });
  const { calls } = user.object("host/network", "Network@1");
  const found = user.discover("Network@1");
  await until(() => found.objects.length > 0);
  await expect(calls.allow({ names: ["127.0.0.1"] })).rejects.toThrow(`Port ${port} is used`);
  await new Promise((done) => other.close(done));
  await expect(calls.allow({ names: ["https://hub.lan"] })).rejects.toThrow("Leave out https://");
  await expect(calls.allow({ names: [] })).rejects.toThrow("Give its address");
  expect(existsSync(join(data(), "certificate"))).toBe(false);
}, 20_000);

test("a certificate that was given at the start is not changed here, and only administrators see any of it", async () => {
  const given = makeCertificate({ folder: join(root, "given"), names: ["127.0.0.1"] });
  const network = { hostnames: given.names, certFile: given.certFile, keyFile: given.keyFile, port: 0, hubPort: 1 };
  await start({ ...free, network, isCertificateGiven: true });
  const { calls, state } = follow();
  await until(() => state.certificate === "files");
  const before = readFileSync(given.certFile, "utf8");
  await expect(calls.allow({ names: ["127.0.0.1"] })).rejects.toThrow("--cert");
  await expect(calls.close()).rejects.toThrow("--cert");
  expect(readFileSync(given.certFile, "utf8")).toBe(before);

  const permissions = { ...NOTHING, read: ["*"], control: ["*"], edit: ["*"], create: ["*"], code: true };
  const { key } = await user.object("hub/clients", "Clients@1").calls.add({ uid: "guest", name: "Guest", permissions });
  const guest = createHub({ url: server.url, uid: "guest", key, keys: memoryKey() });
  const found = guest.discover("*");
  await until(() => found.objects.some(({ id }) => id === "host/host"));
  expect(found.objects.map(({ id }) => id)).not.toContain("host/network");
  await expect(guest.object("host/network", "Network@1").calls.close()).rejects.toThrow();
  guest.close();
}, 20_000);
