// The parts of step 2 that must hold for any sequence of changes.

import { afterEach, describe, expect, test } from "bun:test";
import { type Broker, type Entry, type HubMessage, type Json, Broker as RealBroker } from "@mixion/core";
import type { Gap } from "../src";
import { cleanUp, connect, createBroker, settle, until } from "./helpers";

afterEach(cleanUp);

let seed = 7;
function random(max: number): number {
  seed = (seed * 48271) % 2147483647;
  return seed % max;
}

/** Changes a few random places in a JSON value, or replaces it. */
function mutate(value: Json, depth = 3): Json {
  const isObject = typeof value === "object" && value !== null && !Array.isArray(value);
  if (!isObject || random(12) === 0) return randomJson(depth);
  const result = { ...value };
  for (let i = random(3); i >= 0; i--) {
    const key = ["a", "b", "c", "long name", "__proto__", "7"][random(6)]!;
    let next: Json | undefined = randomJson(depth - 1);
    const action = random(4);
    if (action === 0) {
      delete result[key];
      continue;
    }
    if (action === 1 && Object.hasOwn(result, key)) next = mutate(result[key]!, depth - 1);
    Object.defineProperty(result, key, { value: next, enumerable: true, configurable: true, writable: true });
  }
  return result;
}

function randomJson(depth: number): Json {
  const kind = random(depth > 0 ? 7 : 4);
  if (kind === 0) return random(5);
  if (kind === 1) return random(2) === 0;
  if (kind === 2) return "text".repeat(random(4));
  if (kind === 3) return [];
  if (kind === 4) return Array.from({ length: random(3) }, () => randomJson(depth - 1));
  let result: Json = {};
  for (let i = random(4); i > 0; i--) result = mutate(result, depth - 1);
  return result;
}

const text = (value: unknown) => JSON.stringify(value, (_, item) => sorted(item));
function sorted(item: unknown): unknown {
  if (typeof item !== "object" || item === null || Array.isArray(item)) return item;
  return Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1));
}

/** A client whose connection is congested until `drain` is called. */
function slowClient(broker: Broker) {
  let isCongested = false;
  let value: Json = null;
  let received = 0;
  const session = broker.connect({
    isCongested: () => isCongested,
    send: (message: HubMessage) => {
      // Through JSON, as on a network.
      const copy = JSON.parse(JSON.stringify(message)) as HubMessage;
      if (copy.op !== "value" && copy.op !== "patch") return;
      received++;
      value = copy.op === "value" ? copy.value : apply(value, copy.patch);
    },
  });
  session.receive({ op: "hello", protocol: 2, uid: "slow" });
  session.receive({ op: "subscribe", id: 1, object: "owner/o", ports: ["outs.data"] });
  return {
    get value() {
      return value;
    },
    get received() {
      return received;
    },
    congest: () => (isCongested = true),
    drain: () => {
      isCongested = false;
      session.drain();
    },
  };
}

/** Merge Patch written a second time, so that the test does not trust the code it tests. */
function apply(target: Json, patch: Json): Json {
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) return patch;
  const isObject = typeof target === "object" && target !== null && !Array.isArray(target);
  const result = new Map<string, Json>(isObject ? Object.entries(target) : []);
  for (const [key, item] of Object.entries(patch)) {
    if (item === null) result.delete(key);
    else result.set(key, apply(result.get(key) ?? null, item));
  }
  return Object.fromEntries(result);
}

async function shareData(broker: Broker) {
  const owner = connect(broker, "owner");
  const type = await owner.defineType({ name: "x.Data", version: 1, outs: { data: "any" } });
  return (await owner.share(type, { key: "o" })).outs.data;
}

test("random changes give every subscriber the same value, also when they are combined", async () => {
  for (let round = 0; round < 60; round++) {
    const broker = createBroker();
    const data = await shareData(broker);
    data.set(randomJson(3));
    let fast: Json = null;
    let limited: Json = null;
    const reader = connect(broker).object("owner/o").port("outs.data");
    reader.subscribe((value) => (fast = value));
    reader.subscribe((value) => (limited = value), { maxHz: 400 });
    const slow = slowClient(broker);
    await settle();

    for (let i = 0; i < 40; i++) {
      if (random(4) === 0) slow.congest();
      if (random(4) === 0) slow.drain();
      const next = mutate(data.value);
      if (random(2) === 0 || typeof next !== "object" || Array.isArray(next)) data.set(next);
      else data.patch({ a: randomJson(1), b: null });
      if (random(3) === 0) await Promise.resolve();
      if (random(6) === 0) await settle();
    }
    slow.drain();
    await settle();
    const expected = text(data.value);
    expect(text(fast)).toBe(expected);
    expect(text(slow.value)).toBe(expected);
    await until(() => text(limited) === expected, "the limited subscriber catches up");
  }
});

test("a slow subscriber gets few messages, and does not delay others", async () => {
  const broker = createBroker();
  const data = await shareData(broker);
  const slow = slowClient(broker);
  let count = 0;
  connect(broker).object("owner/o").port("outs.data").subscribe(() => count++);
  await settle();
  slow.congest();
  const before = slow.received;
  for (let i = 1; i <= 1000; i++) data.set(i);
  await settle();
  expect(count).toBe(1001);
  expect(slow.received).toBe(before);
  slow.drain();
  expect([slow.received - before, slow.value]).toEqual([1, 1000]);
});

test("a subscriber can ask for fewer updates", async () => {
  const data = await shareData(createBroker());
  const seen: unknown[] = [];
  data.subscribe((value) => seen.push(value), { maxHz: 50 });
  await settle();
  const start = performance.now();
  for (let i = 0; i < 20; i++) {
    data.set(i);
    await Bun.sleep(5);
  }
  await until(() => seen.at(-1) === 19);
  // The computer decides how long it took. One each 20 ms, and the first and the last.
  expect(seen.length).toBeLessThanOrEqual((performance.now() - start) / 20 + 2);
});

test("one changed entry in a large map is sent as a small change", async () => {
  const broker = createBroker();
  const data = await shareData(broker);
  const user = connect(broker);
  const map = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`k${i}`, { title: `Title ${i}` }]));
  data.set(map);
  user.object("owner/o").port("outs.data").subscribe(() => {});
  await settle();
  user.log.length = 0;
  data.set({ ...map, k5: { title: "New" } });
  await settle();
  expect(user.log).toMatchObject([{ op: "patch", patch: { k5: { title: "New" } } }]);
});

describe("history", () => {
  const isEntry = (item: Entry | Gap): item is Entry => !("gap" in item);

  async function shareLog(broker: Broker | (() => Broker), keep: number | null = 100_000) {
    const owner = connect(broker, "owner");
    const type = await owner.defineType({
      name: "x.Log",
      version: 1,
      outs: { level: "number" },
      events: { line: { data: { n: "integer" } } },
    });
    const log = await owner.share(type, {
      key: "log",
      ...(keep !== null && { keep: { "events.line": keep, "outs.level": keep } }),
    });
    return { owner, log };
  }

  function follow(port: { follow(options: { last?: number }): AsyncGenerator<any, void> }, last?: number) {
    const items: (Entry | Gap)[] = [];
    const generator = port.follow(last === undefined ? {} : { last });
    void (async () => {
      for await (const item of generator) items.push(item);
    })();
    const numbers = () => items.filter(isEntry).map(({ value }) => (value as { n: number }).n);
    return { items, numbers, stop: () => generator.return() };
  }
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

  test("the owner answers, in pages", async () => {
    const broker = createBroker();
    const { log } = await shareLog(broker);
    for (let n = 1; n <= 1200; n++) log.events.line.emit({ n });
    log.outs.level.set(4);
    const { events, outs } = connect(broker).object("owner/log", "x.Log@1");
    const numbers = (page: { entries: (Entry | Gap)[] }) =>
      page.entries.filter(isEntry).map(({ value }) => (value as { n: number }).n);
    expect(numbers(await events.line!.history({ last: 3 }))).toEqual([1198, 1199, 1200]);
    const all: number[] = [];
    for (let cursor = ""; ; ) {
      const page = await events.line!.history(cursor ? { cursor } : {});
      all.push(...numbers(page));
      if (!(cursor = page.next)) break;
    }
    expect(all).toEqual(range(1, 1200));
    expect((await outs.level!.history()).entries).toMatchObject([{ seq: 1, value: 4 }]);
  });

  test("without history the answer is no_history, and follow gives what is live", async () => {
    const broker = createBroker();
    const { log } = await shareLog(broker, null);
    const line = connect(broker).object("owner/log").port("events.line");
    expect(line.history()).rejects.toThrow("no history");
    const followed = follow(line, 10);
    await settle();
    for (const n of [1, 2, 3]) log.events.line.emit({ n });
    await until(() => followed.items.length === 3);
    expect(followed.numbers()).toEqual([1, 2, 3]);
  });

  test("follow during constant events delivers every event exactly once, in order", async () => {
    const broker = createBroker();
    const { log } = await shareLog(broker);
    let n = 0;
    const emit = () => log.events.line.emit({ n: ++n });
    for (let i = 0; i < 700; i++) emit();
    const followers: ({ last: number; from: number } & ReturnType<typeof follow>)[] = [];
    for (let i = 0; i < 300; i++) {
      for (let j = random(4); j > 0; j--) emit();
      if (i % 30 === 0) {
        const last = random(650);
        const port = connect(broker).object("owner/log").port("events.line");
        followers.push({ last, from: n, ...follow(port, last) });
      }
      if (random(2) === 0) await Promise.resolve();
      if (random(10) === 0) await Bun.sleep(1);
    }
    await until(() => followers.every(({ numbers }) => numbers().at(-1) === n));
    for (const { numbers, last, from } of followers) {
      const got = numbers();
      expect(got).toEqual(range(got[0]!, n));
      expect(got[0]!).toBeGreaterThan(from - last); // nothing older than asked for
      expect(got.length).toBeGreaterThanOrEqual(last);
    }
  });

  test("follow continues after the connection, the owner and the hub have been away", async () => {
    let broker = createBroker();
    const current = () => broker;
    const { owner, log } = await shareLog(current);
    const user = connect(current, "user");
    const followed = follow(user.object("owner/log").port("events.line"), 0);
    let n = 0;
    const emit = async (count: number, into = log) => {
      for (let i = 0; i < count; i++) {
        into.events.line.emit({ n: ++n });
        if (i % 5 === 0) await Bun.sleep(1);
      }
    };
    await settle();
    await emit(20);
    user.disconnect();
    await emit(50);
    owner.disconnect();
    await emit(50);
    broker.close(); // The hub restarts, and has forgotten everything.
    broker = new RealBroker();
    await emit(50);
    await until(() => followed.numbers().length === n);

    owner.close();
    await settle();
    const restarted = await shareLog(current);
    await emit(50, restarted.log);
    await until(() => followed.numbers().length === n);
    expect(followed.numbers()).toEqual(range(1, n));
    expect(followed.items.every(isEntry)).toBeTrue();
    expect(new Set(followed.items.filter(isEntry).map(({ run }) => run)).size).toBe(2);
    broker.close();
  });

  test("events that are lost for good are shown as a gap", async () => {
    const broker = createBroker();
    const { log } = await shareLog(broker, 5);
    const user = connect(broker, "user");
    const followed = follow(user.object("owner/log").port("events.line"));
    await settle();
    log.events.line.emit({ n: 1 });
    await until(() => followed.items.length === 1);
    user.disconnect();
    for (let n = 2; n <= 20; n++) log.events.line.emit({ n });
    await until(() => followed.numbers().at(-1) === 20);
    expect(followed.numbers()).toEqual([1, 16, 17, 18, 19, 20]);
    expect(followed.items[1]).toMatchObject({ gap: true });
  });

  test("a follower that stops ends its subscription", async () => {
    const broker = createBroker();
    const { log } = await shareLog(broker);
    let isActive = false;
    log.events.line.onDemand(({ active }) => (isActive = active));
    const followed = follow(connect(broker).object("owner/log").port("events.line"));
    await until(() => isActive);
    log.events.line.emit({ n: 1 });
    await until(() => followed.items.length === 1);
    void followed.stop();
    await until(() => !isActive);
  });
});
