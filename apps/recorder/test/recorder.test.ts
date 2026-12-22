// Step 8 of docs/archive/STEPS.md: the Recorder together with a hub.

import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type HubServer, type HubServerOptions, startHub } from "@mixion/hub";
import { createHub, type Entry, type Gap, type Hub, memoryKey, type Permissions } from "@mixion/sdk";
import { startRecorder } from "../server/recorder";

const cleanUps: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanUp of cleanUps.splice(0).reverse()) await cleanUp();
});

async function until(condition: () => unknown, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error(`Did not happen in time: ${condition}`);
    await Bun.sleep(5);
  }
}

const NOTHING: Permissions = { share: [], read: [], use: [], edit: [], create: [], act: [], record: false, code: false, system: false, admin: false };
const KEYS = ["recorder", "sensors", "user", "guest"];
const keyOf = (uid: string) => uid.padEnd(32, "-");

function setUp(options: HubServerOptions = {}) {
  const folder = mkdtempSync(join(tmpdir(), "mixion-"));
  cleanUps.push(() => rmSync(folder, { recursive: true, force: true }));
  const warnings: string[] = [];
  const permissions: Record<string, Partial<Permissions>> = {
    recorder: { share: ["Recorder"], read: ["*"], record: true },
    sensors: { share: ["*"] },
    user: { read: ["*"], use: ["*"], edit: ["*"], share: ["*"] },
    guest: { read: ["Lamp"] },
  };
  let server: HubServer;
  let port = 0;
  const startServer = () => {
    server = startHub({
      port,
      file: join(folder, "hub.sqlite"),
      removeAfterMs: 30,
      trusted: KEYS.map((uid) => ({ uid, key: keyOf(uid), permissions: { ...NOTHING, ...permissions[uid] } })),
      ...options,
    });
    port = server.port;
  };
  startServer();
  cleanUps.push(() => server.stop());
  const connect = (uid: string): Hub => {
    const onWarning = (text: string) => void warnings.push(text);
    const hub = createHub({ url: server.url, uid, keys: memoryKey(keyOf(uid)), onWarning });
    cleanUps.push(() => hub.close());
    return hub;
  };
  return {
    warnings,
    connect,
    stopHub: () => server.stop(),
    startHub: startServer,
    record: async () => {
      const hub = connect("recorder");
      const recorder = await startRecorder(hub, { file: join(folder, "history.sqlite") });
      cleanUps.push(() => recorder.close());
      return { recorder, hub, stop: () => (recorder.close(), hub.close()) };
    },
  };
}

const rules = (hub: Hub) => hub.object("recorder/main", "Recorder@1").ins.rules;
const TEMPERATURES = {
  select: { type: "TemperatureSensor", port: "outs.temperature" },
  keepDays: 365,
};
const valuesOf = (entries: (Entry | Gap)[]) => entries.map((item) => ("gap" in item ? "gap" : item.value));

async function temperatures(user: Hub, object = "sensors/hall"): Promise<unknown[]> {
  try {
    return valuesOf((await user.object(object, "TemperatureSensor@1").outs.temperature.history()).entries);
  } catch (error) {
    return [(error as { code: string }).code];
  }
}

test("there is a gap for the time when the Recorder was stopped", async () => {
  const { connect, record } = setUp();
  const sensors = connect("sensors");
  const sensor = await sensors.share("TemperatureSensor@1", { key: "hall" });
  sensor.outs.temperature.set(20);
  const first = await record();
  const user = connect("user");
  await rules(user).set({ temperatures: TEMPERATURES });
  await until(async () => (await temperatures(user)).includes(20));
  sensor.outs.temperature.set(21);
  await until(async () => (await temperatures(user)).includes(21));

  first.stop();
  await until(async () => (await temperatures(user)).includes("no_history"));
  sensor.outs.temperature.set(22);
  await Bun.sleep(50);
  sensor.outs.temperature.set(23);
  // The owner gives the value its time, by its own estimate of the hub's clock.
  const missed = sensors.now();
  const second = await record();
  await until(async () => (await temperatures(user)).includes(23));
  expect(await temperatures(user)).toEqual([20, 21, "gap", 23]);
  const { entries } = await user.object("sensors/hall").port("outs.temperature").history({});
  const gap = entries[2] as Gap;
  expect(gap.to).toBeLessThanOrEqual(missed);
  expect(gap.to - gap.from).toBeGreaterThanOrEqual(49);

  // If it comes back to the same value, nothing was missed.
  second.stop();
  await record();
  await until(async () => !(await temperatures(user)).includes("no_history"));
  await Bun.sleep(100);
  sensor.outs.temperature.set(24);
  await until(async () => (await temperatures(user)).includes(24));
  expect(await temperatures(user)).toEqual([20, 21, "gap", 23, 24]);
});

test("a client without `read` for a port cannot get its history", async () => {
  const { connect, record } = setUp();
  const sensors = connect("sensors");
  const sensor = await sensors.share("TemperatureSensor@1", { key: "hall" });
  sensor.outs.temperature.set(20);
  const lamp = await sensors.share("Lamp@1", { key: "lamp" });
  lamp.outs.on.set(true);
  await record();
  const user = connect("user");
  await rules(user).set({
    temperatures: TEMPERATURES,
    lamps: { select: { type: "Lamp", port: "outs.on" } },
  });
  await until(async () => (await temperatures(user)).includes(20));
  const guest = connect("guest");
  expect(await temperatures(guest)).toEqual(["denied"]);
  await until(async () => valuesOf((await guest.object("sensors/lamp").port("outs.on").history()).entries).includes(true));

  // Asking the Recorder itself does not help, since only the hub can do that.
  expect(guest.request({ op: "history", object: "recorder/main", port: "ins.rules" })).rejects.toThrow("may not read");
  expect(guest.request({ op: "history.provide", object: "sensors/lamp", ports: ["outs.on"] })).rejects.toThrow(
    "may not record",
  );
});

test(
  "the history of a device that is offline can be read, also after the hub has restarted",
  async () => {
    const { connect, record, stopHub, startHub, warnings } = setUp();
    const sensors = connect("sensors");
    const type = await sensors.defineType({
      name: "acme.Meter",
      version: 1,
      extends: "TemperatureSensor@1",
      events: { dropped: { data: { by: "number" } } },
    });
    const sensor = await sensors.share(type, { key: "hall", name: "Hall" });
    const other = await sensors.share("TemperatureSensor@1", { key: "attic" });
    sensor.outs.temperature.set(20);
    await record();
    const user = connect("user");
    const dropped = { select: { object: "sensors/hall", port: "events.dropped" } };
    await rules(user).set({ dropped, hall: { select: { object: "sensors/hall", port: "outs.temperature" } } });
    await until(async () => (await temperatures(user)).includes(20));
    sensor.events.dropped.emit({ by: 5 });
    const events = async (hub: Hub) => {
      const { entries } = await hub.object("sensors/hall").port("events.dropped").history({ last: 10 });
      return valuesOf(entries);
    };
    await until(async () => (await events(user)).length === 1);
    const found = user.discover("TemperatureSensor");
    await found.ready;
    sensors.close();
    await until(() => found.objects.length === 1);
    expect(other.online).toBe(true); // Nobody records it, so it is not listed any more.
    expect(found.objects[0]).toMatchObject({ name: "Hall", online: false });
    expect(found.objects[0]!.descriptor.recorded).toEqual(["events.dropped", "outs.temperature"]);
    expect(await temperatures(user)).toEqual([20, "gap"]);

    await stopHub();
    startHub();
    await until(() => user.status === "online");
    await until(async () => (await temperatures(user))[0] === 20);
    expect(await temperatures(user)).toEqual([20, "gap"]);
    expect(await events(user)).toEqual([{ by: 5 }, "gap"]);
    expect(user.object("sensors/hall").port("ins.none").history()).rejects.toThrow("has no ins.none");
    const again = connect("user").discover("acme.Meter");
    await again.ready;
    expect(again.objects.map(({ name, online }) => [name, online])).toEqual([["Hall", false]]);

    // When its history is gone, so is the device.
    await connect("user").object("recorder/main", "Recorder@1").ins.rules.set({});
    await Bun.sleep(100);
    await user.object("recorder/main", "Recorder@1").calls.forget({ object: "sensors/hall", port: "outs.temperature" });
    expect(again.objects.length).toBe(1);
    await user.object("recorder/main", "Recorder@1").calls.forget({ object: "sensors/hall", port: "events.dropped" });
    await until(() => again.objects.length === 0);
    expect(warnings.filter((text) => !text.includes("sensors"))).toEqual([]);
  },
  20_000,
);

test("there is a gap while the device is offline, and for events too", async () => {
  const { connect, record } = setUp();
  const button = {
    name: "acme.Button",
    version: 1,
    outs: { level: "number" },
    events: { pressed: {} },
  } as const;
  const share = async () => {
    const hub = connect("sensors");
    return { hub, object: await hub.share(await hub.defineType(button), { key: "button" }) };
  };
  const first = await share();
  await record();
  const user = connect("user");
  await rules(user).set({
    pressed: { select: { type: "acme.Button", port: "events.pressed" } },
    level: { select: { type: "acme.Button", port: "outs.level" } },
  });
  const read = async (port: "events.pressed" | "outs.level") => {
    const { entries } = await user.object("sensors/button").port(port as "events.pressed").history();
    return entries.map((item) => ("gap" in item ? "gap" : item.seq));
  };
  first.object.outs.level.set(1);
  await until(async () => (await read("outs.level").catch(() => [])).length === 1);
  first.object.events.pressed.emit();
  first.object.events.pressed.emit();
  await until(async () => (await read("events.pressed")).length === 2);
  first.hub.close();
  await until(async () => (await read("events.pressed")).at(-1) === "gap");
  await Bun.sleep(20);
  const second = await share();
  await until(async () => (await read("events.pressed")).length === 3);
  second.object.outs.level.set(1);
  second.object.events.pressed.emit();
  await until(async () => (await read("events.pressed")).length === 4);
  expect(await read("events.pressed")).toEqual([1, 2, "gap", 1]);
  await until(async () => (await read("outs.level")).length === 3);
  expect(await read("outs.level")).toEqual([1, "gap", 1]);

  // `follow` joins what was recorded with what comes.
  const items: unknown[] = [];
  const log = user.object("sensors/button").port("events.pressed").follow({ last: 10 });
  void (async () => {
    for await (const item of log) items.push("gap" in item ? "gap" : item.seq);
  })();
  await until(() => items.length === 4);
  second.object.events.pressed.emit();
  await until(() => items.length === 5);
  expect(items).toEqual([1, 2, "gap", 1, 2]);
  await log.return();
});

test("rules select ports by type and labels, and tell what has become of them", async () => {
  const { connect, record } = setUp();
  const sensors = connect("sensors");
  const share = (key: string, room: string) => sensors.share("TemperatureSensor@1", { key, labels: { room } });
  const hall = await share("hall", "hall");
  const attic = await share("attic", "attic");
  await record();
  const user = connect("user");
  const recorder = user.object("recorder/main", "Recorder@1");
  await recorder.ins.rules.set({
    hall: { select: { ...TEMPERATURES.select, labels: { room: "hall" } }, minInterval: 60, keepDays: 7 },
    attic: { select: { object: "sensors/attic", port: "outs.temperature" } },
    everything: { select: { port: "outs.temperature" } },
    gone: { select: { object: "sensors/gone", port: "outs.temperature" } },
    wrong: { select: { object: "sensors/attic", port: "outs.smell" } },
    call: { select: { type: "Switchable", port: "calls.toggle" } },
  });
  await until(async () => Object.keys((await recorder.outs.rules.get()) ?? {}).length === 6);
  const createdBy = { client: "user", user: "" };
  expect(await recorder.outs.rules.get()).toEqual({
    hall: { ports: 1, error: "", createdBy },
    attic: { ports: 1, error: "", createdBy },
    everything: { ports: 0, error: "The rule must have an object or a type", createdBy },
    gone: { ports: 0, error: "sensors/gone is not there", createdBy },
    wrong: { ports: 0, error: "sensors/attic has no outs.smell", createdBy },
    call: { ports: 0, error: "", createdBy },
  });
  expect(await recorder.outs.ports.get()).toBe(2);

  // `minInterval` gives only the first value for now, and the other sensor has no limit.
  for (const level of [1, 2, 3]) {
    hall.outs.temperature.set(level);
    attic.outs.temperature.set(level);
    await Bun.sleep(30);
  }
  await until(async () => (await temperatures(user, "sensors/attic")).length === 3);
  expect(await temperatures(user)).toEqual([1]);

  // Without its rule, a port is not recorded, but its history is kept.
  await recorder.ins.rules.patch({ attic: null });
  await until(async () => (await recorder.outs.ports.get()) === 1);
  attic.outs.temperature.set(4);
  await Bun.sleep(50);
  expect(await temperatures(user, "sensors/attic")).toEqual([1, 2, 3, "gap"]);

  // An object that comes later is recorded too, and one that moves to another room is not.
  await share("hall-2", "hall");
  await until(async () => (await recorder.outs.ports.get()) === 2);
  await sensors.request({ op: "rename", object: "sensors/hall", labels: { room: "cellar" } });
  await until(async () => (await recorder.outs.ports.get()) === 1);
});

test("history that the owner keeps is used for what the Recorder does not have", async () => {
  const { connect, record } = setUp();
  const sensors = connect("sensors");
  const keep = { "outs.temperature": 10 };
  const sensor = await sensors.share("TemperatureSensor@1", { key: "hall", keep });
  sensor.outs.temperature.set(20);
  sensor.outs.temperature.set(21);
  const user = connect("user");
  const { stop } = await record();
  expect(await temperatures(user)).toEqual([20, 21]);
  await rules(user).set({ temperatures: TEMPERATURES });
  await until(async () => (await temperatures(user)).length === 1);
  expect(await temperatures(user)).toEqual([21]);
  stop();
  await until(async () => (await temperatures(user)).length === 2);
});

test("records of a stream are recorded, and other streams are not", async () => {
  const { connect, record } = setUp();
  const sensors = connect("sensors");
  const type = await sensors.defineType({
    name: "test.Plug",
    version: 1,
    outs: {
      power: { type: "records", items: { type: "struct", fields: { watts: "number" } } },
      audio: { type: "audio" },
    },
  });
  const plug = await sensors.share(type, { key: "plug" });
  const first = await record();
  const user = connect("user");
  await rules(user).set({
    power: { select: { type: "test.Plug", port: "outs.power" } },
    audio: { select: { type: "test.Plug", port: "outs.audio" } },
  });
  const status = user.object("recorder/main", "Recorder@1").outs.rules;
  await until(async () => (await status.get())?.audio?.error);
  expect((await status.get())!.audio!.error).toBe("outs.audio is a stream of audio, which cannot be recorded");
  expect((await status.get())!.power).toMatchObject({ ports: 1, error: "" });

  // The Recorder is enough to make it run.
  await until(() => plug.outs.power.isActive);
  for (const watts of [1, 2, 3]) plug.outs.power.write({ watts });
  const history = async () => {
    const found = await user.object("sensors/plug").port("outs.power").history().catch(() => ({ entries: [] }));
    return found.entries.map((item: any) => ("gap" in item ? "gap" : item.value.watts));
  };
  await until(async () => (await history()).length === 3);
  expect(await history()).toEqual([1, 2, 3]);

  // Without the Recorder, some are lost, and their numbers tell so.
  first.stop();
  await until(() => !plug.outs.power.isActive);
  await Bun.sleep(20);
  plug.outs.power.write({ watts: 4 });
  const second = await record();
  await until(() => plug.outs.power.isActive);
  // It was made a moment before the Recorder knew that it receives, and still belongs after the gap.
  plug.outs.power.write({ watts: 5 }, { time: sensors.now() - 10 });
  await until(async () => (await history()).includes(5));
  expect(await history()).toEqual([1, 2, 3, "gap", 5]);

  // With none lost, there is no gap.
  second.stop();
  await until(() => !plug.outs.power.isActive);
  await record();
  await until(() => plug.outs.power.isActive);
  plug.outs.power.write({ watts: 6 });
  await until(async () => (await history()).includes(6));
  expect(await history()).toEqual([1, 2, 3, "gap", 5, 6]);
});
