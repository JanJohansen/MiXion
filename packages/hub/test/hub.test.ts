// Step 3 of docs/archive/STEPS.md: the hub and the network.

import { Database } from "bun:sqlite";
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { connect as connectTcp } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHub, type Entry, type Hub, type HubOptions } from "@mixion/sdk";
import { type HubServer, type HubServerOptions, startHub } from "../src";

const cleanUps: (() => unknown)[] = [];
// Not after each test, since they run at the same time.
afterAll(async () => {
  for (const cleanUp of cleanUps.splice(0).reverse()) await cleanUp();
});

function start(options: HubServerOptions = {}): HubServer {
  const server = startHub({ port: 0, isOpen: true, ...options });
  cleanUps.push(() => server.stop());
  return server;
}

function client(url: string, uid: string, options: HubOptions = {}): Hub {
  const hub = createHub({ url, uid, onWarning: () => {}, ...options });
  cleanUps.push(() => hub.close());
  return hub;
}

function temporaryFile(): string {
  const folder = mkdtempSync(join(tmpdir(), "mixion-"));
  cleanUps.push(() => rmSync(folder, { recursive: true, force: true }));
  return join(folder, "hub.sqlite");
}

async function until(condition: () => unknown, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > end) throw new Error(`Did not happen in time: ${condition}`);
    await Bun.sleep(2);
  }
}

test.concurrent("objects, values and calls work over the network", async () => {
  const { url } = start();
  const lamp = await client(url, "owner").share("Lamp@1", { key: "lamp" });
  lamp.ins.on.onChange((on) => lamp.outs.on.set(on));
  lamp.calls.identify.handle(() => {});
  const found = client(url, "user").discover("Switchable@1");
  await found.ready;
  const remote = found.objects[0]!;
  const seen: unknown[] = [];
  remote.outs.on.subscribe((on) => seen.push(on));
  await remote.ins.on.set(true);
  await until(() => seen.at(-1) === true);
  expect(await client(url, "x").object("owner/lamp", "Lamp@1").calls.identify()).toEqual({});
});

test.concurrent(
  "restarting the hub restores objects, subscriptions and links",
  async () => {
    const file = temporaryFile();
    let server = start({ file });
    const { url, port } = server;
    const knobs = client(url, "knobs");
    const type = await knobs.defineType({ name: "x.Knob", version: 1, outs: { on: "boolean" } });
    const knob = await knobs.share(type, { key: "knob", name: "Knob" });
    const lamp = await client(url, "lamps").share("Lamp@1", { key: "lamp" });
    const user = client(url, "user");
    const events: string[] = [];
    const found = user.discover("*");
    found.on("removed", ({ id }) => events.push(`removed ${id}`));
    await found.ready;
    const seen: unknown[] = [];
    user.object("lamps/lamp", "Lamp@1").ins.on.subscribe((on, { stale }) => seen.push([on, stale]));
    await user.link(knob.outs.on, lamp.ins.on, { exclusive: true });
    knob.outs.on.set(true);
    await until(() => seen.length === 2);

    await server.stop();
    await until(() => seen.length === 3);
    knob.outs.on.set(false);
    server = start({ file, port });
    await until(() => lamp.ins.on.value === false && user.status === "online");
    await until(() => JSON.stringify(seen.at(-1)) === "[false,false]");
    expect(seen.slice(0, 3)).toEqual([[null, false], [true, false], [true, true]]);
    expect(events).toEqual([]);
    expect(found.objects.every(({ online }) => online)).toBeTrue();
    expect(user.object("lamps/lamp", "Lamp@1").ins.on.set(true)).rejects.toThrow("exclusive");

    // With only the hub's own memory: a linked object is listed, though its owner is away.
    knobs.close();
    await Bun.sleep(50);
    await server.stop();
    start({ file, port });
    const other = client(url, "other");
    const again = other.discover("x.Knob");
    await again.ready;
    expect(again.objects.map(({ name, online }) => [name, online])).toEqual([["Knob", false]]);
    expect((await again.objects[0]!.describe()).outs).toEqual({ on: { type: "boolean" } });
  },
  20_000,
);

describe("slow clients", () => {
  /** A WebSocket client that stops reading from its socket, which no library lets us do. */
  async function stalledClient(port: number, ports: string[]) {
    const socket = connectTcp(port, "127.0.0.1");
    cleanUps.push(() => socket.destroy());
    let buffer: Buffer = Buffer.alloc(0);
    const messages: any[] = [];
    let isOpen = false;
    let isClosed = false;
    socket.on("close", () => (isClosed = true)).on("error", () => {});
    socket.on("data", (data: Buffer) => {
      buffer = Buffer.concat([buffer, data]);
      if (!isOpen) {
        const end = buffer.indexOf("\r\n\r\n");
        if (end < 0) return;
        isOpen = true;
        buffer = buffer.subarray(end + 4);
      }
      for (;;) {
        if (buffer.length < 2) return;
        let [size, at] = [buffer[1]! & 127, 2];
        if (buffer.length < 10 && size > 125) return;
        if (size === 126) [size, at] = [buffer.readUInt16BE(2), 4];
        else if (size === 127) [size, at] = [Number(buffer.readBigUInt64BE(2)), 10];
        if (buffer.length < at + size) return;
        if ((buffer[0]! & 15) === 1) messages.push(JSON.parse(buffer.toString("utf8", at, at + size)));
        buffer = buffer.subarray(at + size);
      }
    });
    const send = (message: object) => {
      const data = Buffer.from(JSON.stringify(message));
      const head = data.length < 126 ? [0x81, 0x80 | data.length] : [0x81, 0xfe, data.length >> 8, data.length & 255];
      socket.write(Buffer.concat([Buffer.from([...head, 0, 0, 0, 0]), data])); // a mask of zeros
    };
    socket.write(
      "GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n",
    );
    await until(() => isOpen);
    send({ op: "hello", protocol: 2, uid: "slow" });
    send({ op: "subscribe", id: 1, object: "owner/data", ports });
    await until(() => messages.some(({ op }) => op === "result"));
    return { messages, pause: () => socket.pause(), resume: () => socket.resume(), isClosed: () => isClosed };
  }

  async function shareData(url: string) {
    const owner = client(url, "owner");
    const type = await owner.defineType({
      name: "x.Data",
      version: 1,
      outs: { n: "any" },
      events: { line: { data: { text: "string" } } },
    });
    return owner.share(type, { key: "data" });
  }

  test.concurrent(
    "a slow client gets the newest value, and does not delay the others",
    async () => {
      const { url, port } = start();
      const data = await shareData(url);
      const slow = await stalledClient(port, ["outs.n"]);
      const fast: number[] = [];
      client(url, "fast").object("owner/data").port("outs.n").subscribe((value) => value && fast.push(value.n));
      await until(() => slow.messages.length > 2);
      slow.pause();
      const before = slow.messages.length;
      const filler = "x".repeat(100_000);
      const count = 250;
      for (let n = 1; n <= count; n++) {
        const start = performance.now();
        data.outs.n.set({ n, filler: filler + n });
        await until(() => fast.at(-1) === n);
        expect(performance.now() - start).toBeLessThan(1000);
      }
      slow.resume();
      await until(() => slow.messages.at(-1).value?.n === count || slow.messages.at(-1).patch?.n === count);
      expect(slow.messages.length - before).toBeLessThan(count);
      expect(slow.isClosed()).toBeFalse();
    },
    30_000,
  );

  test.concurrent(
    "a client that falls too far behind with events is disconnected",
    async () => {
      const { url, port } = start();
      const data = await shareData(url);
      const slow = await stalledClient(port, ["events.line"]);
      let received = 0;
      let isFollowing = false;
      client(url, "fast").object("owner/data").port("events.line").subscribe((data) => {
        if ((data as { text: string }).text) received++;
        else isFollowing = true;
      });
      // Events from before it follows are not sent to it.
      await until(() => {
        data.events.line.emit({ text: "" });
        return isFollowing;
      });
      slow.pause();
      const text = "x".repeat(500_000);
      for (let i = 1; i <= 80; i++) {
        data.events.line.emit({ text });
        await until(() => received === i);
      }
      slow.resume();
      await until(() => slow.isClosed());
    },
    30_000,
  );
});

test.concurrent(
  "follow delivers everything once over the network, also after the hub and the owner restart",
  async () => {
    let server = start();
    const { url, port } = server;
    const shareLog = async () => {
      const owner = client(url, "owner");
      const type = await owner.defineType({
        name: "x.Log",
        version: 1,
        events: { line: { data: { n: "integer" } } },
      });
      return { owner, log: await owner.share(type, { key: "log", keep: { "events.line": 100_000 } }) };
    };
    let { owner, log } = await shareLog();
    let n = 0;
    const emit = async (count: number) => {
      for (let i = 0; i < count; i++) {
        log.events.line.emit({ n: ++n });
        if (i % 10 === 0) await Bun.sleep(1);
      }
    };
    await emit(800);
    const got: number[] = [];
    const generator = client(url, "user").object("owner/log").port("events.line").follow({ last: 700 });
    cleanUps.push(() => void generator.return());
    void (async () => {
      for await (const entry of generator) got.push(((entry as Entry).value as { n: number })?.n);
    })();
    await emit(500);
    await until(() => got.at(-1) === n);

    await server.stop();
    await emit(300);
    server = start({ port });
    await emit(300);
    await until(() => got.at(-1) === n);

    owner.close();
    await Bun.sleep(20);
    ({ owner, log } = await shareLog());
    await emit(300);
    await until(() => got.at(-1) === n);
    expect(got).toEqual(Array.from({ length: n - got[0]! + 1 }, (_, i) => got[0]! + i));
    expect(got[0]!).toBeLessThan(800); // it began with history
  },
  30_000,
);

describe("protection", () => {
  const open = (url: string, headers: Record<string, string>) =>
    new Promise<boolean>((resolve) => {
      const socket = new WebSocket(url, { headers } as never);
      socket.onopen = () => {
        socket.close();
        resolve(true);
      };
      socket.onerror = () => resolve(false);
    });

  test.concurrent("only pages from this machine can connect", async () => {
    const { url } = start();
    expect(await open(url, {})).toBeTrue();
    expect(await open(url, { origin: "http://localhost:7400" })).toBeTrue();
    expect(await open(url, { origin: "https://evil.example" })).toBeFalse();
    expect(await open(url, { origin: "http://localhost.evil.example" })).toBeFalse();
    expect(await open(url, { origin: "null" })).toBeFalse();
    expect(await open(url, { host: "evil.example" })).toBeFalse();
  });

  test.concurrent("too large values and malformed messages are refused", async () => {
    const { url } = start({ maxValueBytes: 10_000 });
    const owner = client(url, "owner");
    const type = await owner.defineType({ name: "x.A", version: 1, ins: { a: "string" } });
    const object = await owner.share(type, { key: "a" });
    const remote = client(url, "user").object("owner/a", type);
    expect(remote.ins.a.set("x".repeat(20_000))).rejects.toThrow("the limit is 10000");
    await remote.ins.a.set("ok");
    expect(object.ins.a.value).toBe("ok");

    const answers: any[] = [];
    const socket = new WebSocket(url);
    cleanUps.push(() => socket.close());
    socket.onmessage = ({ data }) => answers.push(JSON.parse(data));
    await new Promise((resolve) => (socket.onopen = resolve));
    const messages = [
      null,
      [],
      { op: "share", id: 1 },
      { op: "hello", protocol: 99, uid: "x" },
      { op: "hello", protocol: 2, uid: "a b" },
      { op: "hello", protocol: 2, uid: "x" },
      { op: "share", id: 2, key: "a", type: 5 },
      { op: "subscribe", id: 3, object: "owner/a", ports: "ins.a" },
      { op: "dance", id: 4 },
      { op: "link", id: 5, from: "#", to: "owner/a#ins.a" },
    ];
    for (const message of messages) socket.send(JSON.stringify(message));
    await until(() => answers.length === messages.length);
    expect(answers.map(({ op, code }) => code ?? op)).toEqual([
      "invalid_value",
      "invalid_value",
      "invalid_value",
      "not_implemented",
      "invalid_value",
      "hello",
      "invalid_value",
      "invalid_value",
      "not_implemented",
      "not_found",
    ]);
  });

  test.concurrent("nobody else can be the hub", async () => {
    const { url } = start();
    const hub = client(url, "hub");
    await Bun.sleep(100);
    expect(hub.status).toBe("connecting");
  });
});

test.concurrent("persistent objects are in the hub's file", async () => {
  const file = temporaryFile();
  let server = start({ file });
  let owner = client(server.url, "owner");
  const def = { name: "x.Note", version: 1, ins: { text: "string" }, outs: { data: "any" } } as const;
  const type = await owner.defineType(def);
  const note = await owner.share(type, { key: "note", persist: true });
  await client(server.url, "user").object("owner/note").port("ins.text").set("milk");
  note.outs.data.set({ a: [1] });
  const seen: unknown[] = [];
  client(server.url, "user2").object("owner/note").port("outs.data").subscribe((data) => seen.push(data));
  await until(() => seen.at(-1));
  await server.stop();
  owner.close();

  server = start({ file });
  owner = client(server.url, "owner");
  const again = await owner.share(await owner.defineType(def), { key: "note", persist: true });
  expect(again.ins.text.value).toBe("milk");
  expect(again.outs.data.value).toEqual({ a: [1] });

  // Too much is not saved, and what was saved before is kept.
  const large = "x".repeat(900_000);
  const many = Object.fromEntries(["a", "b", "c", "d", "e"].map((key) => [key, ""]));
  again.outs.data.set(many);
  for (const key of Object.keys(many)) again.outs.data.patch({ [key]: large });
  await Bun.sleep(1300);
  await server.stop();
  owner.close();
  server = start({ file });
  const last = client(server.url, "owner");
  expect((await last.share(await last.defineType(def), { key: "note", persist: true })).ins.text.value).toBe("milk");
  await last.object("owner/note").remove();
  await server.stop();

  server = start({ file });
  const found = client(server.url, "user").discover("x.Note");
  await found.ready;
  expect(found.objects).toEqual([]);
});

test.concurrent("the hub shares itself", async () => {
  const { url } = start();
  const user = client(url, "user", { name: "Some user" });
  const { outs } = user.object("hub/hub", "Hub@1");
  let clients: Record<string, { name: string }> = {};
  outs.clients.subscribe((value) => (clients = value ?? {}));
  await until(() => clients.user?.name === "Some user");
  expect(await outs.version.get()).toBe("0.1.0");
  await client(url, "late").ready;
  await until(() => "late" in clients);
});

test("data from an earlier version is refused, and is not changed", () => {
  const file = temporaryFile();
  const db = new Database(file, { create: true });
  db.run("CREATE TABLE devices (uid TEXT PRIMARY KEY, data TEXT NOT NULL)");
  db.run("PRAGMA user_version = 5");
  db.close();
  const before = readFileSync(file);
  expect(() => startHub({ port: 0, file })).toThrow("bun mixion convert");
  expect(readFileSync(file)).toEqual(before);
});
