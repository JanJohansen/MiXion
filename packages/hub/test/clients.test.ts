// Step 5 of docs/archive/STEPS.md: approval, keys and permissions over the network.

import { afterEach, beforeEach, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHub, type Hub, type HubOptions, memoryKey, type Permissions } from "@mixion/sdk";
import { findHubs } from "@mixion/sdk/find";
import { type HubServer, type HubServerOptions, startHub } from "../src";

const FIXTURES = join(import.meta.dir, "fixtures");
const ALL: Permissions = {
  share: ["*"],
  read: ["*"],
  control: ["*"],
  edit: ["*"],
  create: ["*"],
  act: [],
  record: false,
  code: false,
  system: false,
  admin: false,
};
const NOTHING: Permissions = { ...ALL, share: [], read: [], control: [], edit: [], create: [] };

const cleanUps: (() => unknown)[] = [];
let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "mixion-"));
  cleanUps.push(() => rmSync(folder, { recursive: true, force: true }));
});
afterEach(async () => {
  for (const cleanUp of cleanUps.splice(0).reverse()) await cleanUp();
});

const start = (options: HubServerOptions = {}): HubServer => {
  const server = startHub({ port: 0, file: join(folder, "hub.sqlite"), ...options });
  cleanUps.push(() => server.stop());
  return server;
};

const client = (url: string, uid: string, options: HubOptions = {}) => {
  const warnings: string[] = [];
  const keys = memoryKey();
  const hub = createHub({ url, uid, keys, onWarning: (text) => warnings.push(text), ...options });
  cleanUps.push(() => hub.close());
  return Object.assign(hub, { warnings, keys: options.keys ?? keys });
};

async function until(condition: () => unknown, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > end) throw new Error(`Did not happen in time: ${condition}`);
    await Bun.sleep(2);
  }
}

async function administrator(server: HubServer) {
  const hub = client(server.url, "admin");
  await until(() => hub.status === "waiting");
  await hub.setUp(server.setupCode!);
  await until(() => hub.status === "online");
  const { calls, outs } = hub.object("hub/clients", "Clients@1");
  const state = { waiting: {} as Record<string, any>, clients: {} as Record<string, any> };
  outs.waiting.subscribe((value) => (state.waiting = value ?? {}));
  outs.clients.subscribe((value) => (state.clients = value ?? {}));
  const request = (uid: string) => Object.entries(state.waiting).find(([, item]) => item.uid === uid);
  const approve = async (uid: string, permissions: Permissions) => {
    await until(() => request(uid));
    const [id] = request(uid)!;
    await calls.approve({ id, permissions });
    await until(() => !state.waiting[id]);
  };
  return { hub, calls, state, request, approve };
}

const codeOf = (promise: Promise<unknown>) => promise.then(() => "ok", (error) => error.code);

test("the first administrator enters the setup code, and then approves others", async () => {
  const codes: string[] = [];
  const server = start({ onSetupCode: (code) => codes.push(code) });
  expect(codes).toEqual([server.setupCode!]);
  const guesser = client(server.url, "guesser");
  await until(() => guesser.status === "waiting");
  expect(guesser.approval).toEqual({ code: expect.stringMatching(/^\d{3} \d{3}$/), canSetUp: true });
  for (let i = 0; i < 10; i++) expect(await codeOf(guesser.setUp("AAAA-AAAA"))).toBe("denied");
  expect(codes).toHaveLength(2); // Guessing makes it start again with a new code.
  expect(await codeOf(guesser.setUp(codes[0]!))).toBe("denied");

  const { hub, approve, state, request } = await administrator(server);
  expect(hub.permissions.admin).toBeTrue();
  expect(server.setupCode).toBeNull();
  expect(await codeOf(guesser.setUp(codes[1]!))).toBe("denied");

  // A lamp asks, and works as soon as it has been approved, without a reconnect.
  const lamp = client(server.url, "lamp", { name: "Kitchen lamp", wants: { share: ["Lamp"] } });
  const shared = lamp.share("Lamp@1", { key: "lamp" });
  await until(() => request("lamp"));
  expect(request("lamp")![1]).toEqual({
    uid: "lamp",
    name: "Kitchen lamp",
    code: lamp.approval!.code,
    wants: { ...NOTHING, share: ["Lamp"] },
    reason: "new",
    address: "127.0.0.1",
    time: expect.any(Number),
  });
  expect(lamp.warnings).toEqual([`Waiting for approval. The code is ${lamp.approval!.code}`]);
  expect(lamp.approval!.canSetUp).toBeFalse();
  await approve("lamp", { ...NOTHING, share: ["Lamp"] });
  (await shared).ins.on.onChange(() => {});
  await hub.object("lamp/lamp", "Lamp@1").ins.on.set(true);
  expect(lamp.keys.get()).toBeString();
  await until(() => state.clients.lamp?.online);
  expect(JSON.stringify(state)).not.toContain(lamp.keys.get()!);
});

test("a key is needed after a restart, and only its hash is stored", async () => {
  const server = start();
  const admin = await administrator(server);
  const lamp = client(server.url, "lamp");
  await admin.approve("lamp", { ...NOTHING, share: ["Lamp"] });
  await until(() => lamp.status === "online");
  const { port } = server;
  await server.stop();
  for (const name of ["hub.sqlite", "hub.sqlite-wal"]) {
    const content = await Bun.file(join(folder, name)).text().catch(() => "");
    expect(content).not.toContain(lamp.keys.get()!);
  }
  const again = start({ port });
  expect(again.setupCode).toBeNull();
  await until(() => lamp.status === "online" && admin.hub.status === "online");
  expect(lamp.permissions.share).toEqual(["Lamp"]);
});

test("a known client without its key must be approved again, and then gets its links back", async () => {
  const server = start({ removeAfterMs: 10 });
  const admin = await administrator(server);
  const knobs = client(server.url, "knobs");
  await admin.approve("knobs", { ...NOTHING, share: ["*"] });
  const type = await knobs.defineType({ name: "x.Knob", version: 1, outs: { on: "boolean" } });
  const knob = await knobs.share(type, { key: "knob" });
  const first = client(server.url, "lamp");
  await admin.approve("lamp", { ...NOTHING, share: ["Lamp"] });
  await first.share("Lamp@1", { key: "lamp" });
  await admin.hub.link(knob.outs.on, "lamp/lamp#ins.on");
  knob.outs.on.set(true);

  // Somebody says that it is the lamp. The real one is not disturbed, and nothing is given away.
  const thief = client(server.url, "lamp", { keys: memoryKey("wrong") });
  await until(() => admin.request("lamp"));
  expect(admin.request("lamp")![1].reason).toBe("no key");
  expect(thief.status).toBe("waiting");
  expect(first.status).toBe("online");
  await admin.calls.refuse({ id: admin.request("lamp")![0] });
  await until(() => !admin.request("lamp"));
  thief.close();
  // It is not listed again at once, so it cannot be a nuisance.
  const again = client(server.url, "lamp");
  await until(() => again.status === "waiting");
  await Bun.sleep(20);
  expect(admin.request("lamp")).toBeUndefined();
  again.close();
  first.close();

  // The lamp gets new software, and has forgotten its key.
  await server.stop();
  start({ port: server.port, removeAfterMs: 10 });
  const reflashed = client(server.url, "lamp");
  const shared = reflashed.share("Lamp@1", { key: "lamp" });
  await until(() => admin.hub.status === "online");
  await admin.approve("lamp", { ...NOTHING, share: ["Lamp"] });
  const lamp = await shared;
  await until(() => lamp.ins.on.value === true);
});

test("permissions can be changed, asked for and withdrawn while a client is connected", async () => {
  const server = start();
  const admin = await administrator(server);
  const program = client(server.url, "program", { wants: { read: ["Lamp"] } });
  await admin.approve("program", NOTHING);
  await until(() => program.status === "online");

  // It may not share lamps, which an administrator is asked about.
  const shared = program.share("Lamp@1", { key: "lamp" });
  await until(() => admin.request("program")?.[1].reason === "more");
  expect(admin.request("program")![1]).toMatchObject({
    code: "",
    wants: { ...NOTHING, share: ["Lamp"] },
  });
  await admin.approve("program", { ...NOTHING, share: ["Lamp"] });
  const lamp = await shared;
  await until(() => !admin.request("program"));
  await admin.hub.object("program/lamp", "Lamp@1").ins.on.set(true);
  expect(lamp.ins.on.value).toBeTrue();

  // Withdrawn, and given back.
  const found = admin.hub.discover("Lamp@1");
  await found.ready;
  expect(found.objects[0]!.online).toBeTrue();
  await admin.calls.change({ uid: "program", permissions: NOTHING });
  await until(() => !found.objects[0]!.online);
  expect(program.status).toBe("online");
  await Bun.sleep(20);
  expect(admin.request("program")).toBeUndefined(); // It does not nag about what was taken away.
  await admin.calls.change({ uid: "program", permissions: { ...NOTHING, share: ["Lamp"] } });
  await until(() => found.objects[0]!.online);

  // The setup code is only for the first one, and the last administrator must stay.
  expect(await codeOf(admin.calls.change({ uid: "admin", permissions: ALL }))).not.toBe("ok");
  expect(await codeOf(admin.calls.remove({ uid: "admin" }))).not.toBe("ok");

  await admin.calls.remove({ uid: "program" });
  await until(() => program.status === "waiting");
  expect(admin.state.clients.program).toBeUndefined();
});

test("only an administrator can see or use the list of clients", async () => {
  const server = start();
  const admin = await administrator(server);
  const other = client(server.url, "other");
  await admin.approve("other", ALL);
  await until(() => other.status === "online");
  const found = other.discover("*", { internal: true });
  await found.ready;
  expect(found.objects.map(({ id }) => id)).toEqual(["hub/hub"]);
  const { calls, outs } = other.object("hub/clients", "Clients@1");
  expect(await codeOf(calls.change({ uid: "other", permissions: { ...ALL, admin: true } }))).toBe("denied");
  expect(await codeOf(calls.newKey({ uid: "admin" }))).toBe("denied");
  expect(await codeOf(outs.clients.history())).toBe("denied");
  expect(await codeOf(other.share("Clients@1", { key: "fake" }))).toBe("denied");
});

test("the hub's audit event tells who did what", async () => {
  const server = start();
  const admin = await administrator(server);
  const lamp = client(server.url, "lamp");
  await admin.approve("lamp", { ...NOTHING, share: ["Lamp"] });
  (await lamp.share("Lamp@1", { key: "lamp" })).calls.identify.handle(() => {});
  const { ins, calls } = admin.hub.object("lamp/lamp", "Lamp@1");
  for (let i = 0; i < 20; i++) await ins.brightness.set(i);
  await calls.identify();
  const { entries } = await admin.hub.object("hub/hub", "Hub@1").events.audit.history({ last: 10 });
  expect(entries.map((entry) => ("gap" in entry ? null : entry.value))).toEqual([
    { by: "admin", action: "set up", target: "admin", detail: "admin", through: "", agent: "" },
    { by: "admin", action: "approve", target: "lamp", detail: "lamp", through: "", agent: "" },
    { by: "admin", action: "set", target: "lamp/lamp#ins.brightness", detail: "", through: "", agent: "" },
    { by: "admin", action: "call", target: "lamp/lamp#calls.identify", detail: "", through: "", agent: "" },
  ]);
});

test("a program that was started with the hub has its key from there", async () => {
  const permissions = { ...NOTHING, admin: true };
  const server = start({ trusted: [{ uid: "host", key: "secret", permissions }] });
  const host = client(server.url, "host", { key: "secret" });
  await until(() => host.status === "online");
  expect(server.setupCode).toBeString(); // It does not count as the first administrator.
  const fake = client(server.url, "host", { key: "guess" });
  await until(() => fake.warnings.length > 0);
  expect(fake.status).toBe("connecting");
  expect(fake.warnings[0]).toContain("reserved");

  const { key } = await host.object("hub/clients", "Clients@1").calls.add({
    uid: "plugin-x",
    name: "X",
    permissions: { ...NOTHING, share: ["Lamp"] },
  });
  const plugin = client(server.url, "plugin-x", { key });
  await plugin.share("Lamp@1", { key: "lamp" });
});

test("other machines need encryption and the right name, and notice a hub by mDNS", async () => {
  const certFile = join(FIXTURES, "localhost.cert.pem");
  const keyFile = join(FIXTURES, "localhost.key.pem");
  expect(() => start({ isOpen: true, network: { hostnames: ["localhost"], port: 0, certFile, keyFile } })).toThrow(
    "without approval",
  );
  expect(() => start({ network: { hostnames: ["x"], port: 0, certFile: "missing.pem", keyFile } })).toThrow();

  const server = start({ network: { hostnames: ["localhost"], port: 0, certFile, keyFile, announce: true } });
  expect(server.networkUrl).toMatch(/^wss:\/\/localhost:\d+$/);
  const ca = readFileSync(certFile, "utf8");
  const connect = (headers: Record<string, string> = {}) =>
    new Promise<string>((resolve) => {
      const socket = new WebSocket(server.networkUrl!, { tls: { ca }, headers } as never);
      socket.onopen = () => socket.send(JSON.stringify({ op: "hello", protocol: 2, uid: "phone" }));
      socket.onmessage = ({ data }) => {
        resolve(JSON.parse(data).op);
        socket.close();
      };
      socket.onerror = () => resolve("refused");
    });
  expect(await connect()).toBe("waiting");
  expect(await connect({ origin: "https://localhost:7401" })).toBe("waiting");
  expect(await connect({ origin: "https://evil.example.com" })).toBe("refused");
  const https = server.networkUrl!.replace("wss", "https");
  const evil = await fetch(https, { headers: { host: "evil.example.com" }, tls: { ca } });
  expect(evil.status).toBe(403);
  expect(await codeOf(fetch(https.replace("https", "http")))).not.toBe("ok");

  if (process.env.CI) return; // Build machines often have no multicast.
  expect(await findHubs({ waitMs: 500 })).toContain(server.networkUrl!);
});

test("a renewed certificate is used without a restart", async () => {
  const certFile = join(folder, "cert.pem");
  const keyFile = join(folder, "key.pem");
  const install = (name: string) => {
    copyFileSync(join(FIXTURES, `${name}.key.pem`), keyFile);
    copyFileSync(join(FIXTURES, `${name}.cert.pem`), certFile);
  };
  install("localhost");
  const server = start({ network: { hostnames: ["localhost"], port: 0, certFile, keyFile, checkMs: 50 } });
  const url = server.networkUrl!.replace("wss", "https");
  const isTrusted = async (name: string) => {
    const ca = readFileSync(join(FIXTURES, `${name}.cert.pem`), "utf8");
    return (await codeOf(fetch(url, { tls: { ca }, keepalive: false }))) === "ok";
  };
  expect([await isTrusted("localhost"), await isTrusted("renewed")]).toEqual([true, false]);
  install("renewed");
  await Bun.sleep(300);
  expect([await isTrusted("localhost"), await isTrusted("renewed")]).toEqual([false, true]);
});

test("too much before the approval ends the connection", async () => {
  const server = start();
  const socket = new WebSocket(server.url);
  const closed = new Promise<number>((resolve) => (socket.onclose = ({ code }) => resolve(code)));
  socket.onopen = () => socket.send(JSON.stringify({ op: "hello", protocol: 2, uid: "x", name: "x".repeat(20_000) }));
  expect(await closed).toBe(1009);

  const many: Hub[] = [];
  for (let i = 0; i < 11; i++) many.push(client(server.url, `many-${i}`));
  await until(() => many.filter(({ status }) => status === "waiting").length === 10);
  await until(() => many.some((hub) => (hub as any).warnings[0]?.includes("Too many")));
});

test("an administrator sees the mandates and gives an agent permissions of its own", async () => {
  const server = start();
  let { hub, calls, approve } = await administrator(server);
  const options = { keys: memoryKey(), wants: { share: ["*"], act: ["*"] } };
  const harness = client(server.url, "harness", options);
  await until(() => harness.status === "waiting");
  await approve("harness", { ...NOTHING, share: ["*"], act: ["*"] });
  const shareSession = async (owner: Hub) => {
    const session = await owner.share("Session@1", { key: "session", persist: true });
    session.calls.send.handle(async (_, { asker }) => void (await asker!.through("harness/agent").giveMandate(session.id)));
  };
  await shareSession(harness);
  await harness.share("Agent@1", { key: "agent", persist: true });

  const lists = { mandates: {} as Record<string, any>, agents: {} as Record<string, any> };
  const watch = (from: Hub) => {
    const { outs } = from.object("hub/clients", "Clients@1");
    outs.mandates.subscribe((value) => (lists.mandates = value ?? {}));
    outs.agents.subscribe((value) => (lists.agents = value ?? {}));
  };
  watch(hub);
  await expect(calls.setAgent({ agent: "harness/agent", permissions: { ...ALL, admin: true } })).rejects.toThrow("cannot have the permission `admin`");
  await calls.setAgent({ agent: "harness/agent", permissions: { ...ALL, act: ["*"], record: true } });
  await until(() => lists.agents["harness/agent"]);
  const own = { ...ALL, share: [], act: [], record: false }; // What makes no sense for an agent is left out.
  expect(lists.agents["harness/agent"].permissions).toEqual(own);
  await hub.object("harness/session", "Session@1").calls.send({ text: "x" });
  const mandate = { client: "admin", user: "", agent: "harness/agent", time: expect.any(Number) };
  await until(() => lists.mandates["harness/session"]);
  expect(lists.mandates).toEqual({ "harness/session": mandate });

  // Both are there after a restart.
  const { keys } = hub;
  await server.stop();
  const again = start();
  hub = client(again.url, "admin", { keys });
  harness.close();
  Object.assign(lists, { mandates: {}, agents: {} });
  watch(hub);
  await until(() => lists.mandates["harness/session"] && lists.agents["harness/agent"]);
  expect(lists.agents["harness/agent"].permissions).toEqual(own);

  ({ calls } = hub.object("hub/clients", "Clients@1"));
  await calls.endMandate({ object: "harness/session" });
  await calls.resetAgent({ agent: "harness/agent" });
  await until(() => Object.keys({ ...lists.mandates, ...lists.agents }).length === 0);
  expect(await codeOf(calls.endMandate({ object: "harness/session" }))).toBe("not_found");
  expect(await codeOf(calls.resetAgent({ agent: "harness/agent" }))).toBe("not_found");

  // Permissions end with the agent.
  await calls.setAgent({ agent: "harness/agent", permissions: ALL });
  await until(() => lists.agents["harness/agent"]);
  await hub.object("harness/agent").remove();
  await until(() => !lists.agents["harness/agent"]);
});
