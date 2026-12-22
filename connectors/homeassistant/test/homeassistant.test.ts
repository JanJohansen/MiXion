import { afterAll, expect, test } from "bun:test";
import { Broker, type Picture } from "@mixion/core";
import { createHub, type Hub } from "@mixion/sdk";
import { apiAddress, httpAddress } from "../connection";
import { type ConnectorOptions, startConnector } from "../connector";
import { isSame, kindOf } from "../kinds";
import { FakeHome, TOKEN } from "./fake";

const cleanUps: (() => void)[] = [];
// Not after each test, since they run at the same time.
afterAll(() => {
  for (const cleanUp of cleanUps.splice(0).reverse()) cleanUp();
});

async function until(condition: () => unknown, what = String(condition)): Promise<void> {
  const end = Date.now() + 5000;
  while (!condition()) {
    if (Date.now() > end) throw new Error(`Did not happen in time: ${what}`);
    await Bun.sleep(5);
  }
}

interface Trial {
  home: FakeHome;
  hub: Hub;
  user: Hub;
  log: string[];
  /** Reads a port, such as "light.hall outs.on". It follows it from the first time. */
  at(port: string): any;
  isStale(port: string): boolean;
}

async function start(options: Partial<ConnectorOptions> = {}, home = new FakeHome()): Promise<Trial> {
  const log: string[] = [];
  const onWarning = (text: string) => log.push(text);
  const broker = new Broker({ onWarning });
  const hub = createHub({ broker, uid: "plugin-homeassistant", onWarning });
  const user = createHub({ broker, uid: "user", onWarning });
  const times = { retryMs: 20, confirmMs: 300 };
  const connector = await startConnector(hub, {
    url: home.url,
    token: TOKEN,
    log: (text) => log.push(text),
    ...times,
    ...options,
  });
  cleanUps.push(() => home.stop(), () => broker.close(), () => hub.close(), () => user.close(), () => connector.stop());
  const seen = new Map<string, { value: any; stale: boolean }>();
  const follow = (port: string) => {
    if (!seen.has(port)) {
      seen.set(port, { value: undefined, stale: false });
      const [object, name] = port.split(" ") as [string, "outs.on"];
      user
        .object(`plugin-homeassistant/${object}`)
        .port(name)
        .subscribe((value, { stale }) => void seen.set(port, { value, stale }));
    }
    return seen.get(port)!;
  };
  return { home, hub, user, log, at: (port) => follow(port).value, isStale: (port) => follow(port).stale };
}

/** With everything that the fake one has. */
async function connected(options: Partial<ConnectorOptions> = {}, home?: FakeHome): Promise<Trial> {
  const trial = await start(options, home);
  await until(() => trial.at("connection outs.status") === "connected" && trial.at("connection outs.entities") >= 17);
  return trial;
}

const lamp = (user: Hub, id: string) => user.object(`plugin-homeassistant/${id}`);

test.concurrent("the entities become objects with a fitting type, a name and a room", async () => {
  const { user, at } = await connected();
  const all = user.discover("*");
  await until(() => all.objects.length >= 19);
  const found = Object.fromEntries(
    all.objects
      .filter(({ id }) => id.startsWith("plugin-homeassistant/"))
      .map(({ id, descriptor: { type, name, labels } }) => [id.split("/")[1], [type, name, labels]]),
  );
  expect(found).toEqual({
    connection: ["homeassistant.Connection@1", "Connection to Home Assistant", {}],
    "light.kitchen": ["homeassistant.WhiteAndColorLamp@1", "Kitchen ceiling", { room: "Kitchen" }],
    "light.hall": ["Lamp@1", "Hall", { room: "Hall" }],
    "light.cellar": ["Switchable@1", "Cellar", {}],
    // A part of a device is where the device is. Its LED is a setting, and is left out.
    "switch.pump": ["Switchable@1", "Pump", { room: "Kitchen" }],
    "sensor.outside": ["TemperatureSensor@1", "Outside", {}],
    "sensor.washer": ["homeassistant.PowerSensor@1", "Washer power", { room: "Kitchen" }],
    "sensor.washer_program": ["homeassistant.TextSensor@1", "Washer program", { kind: "enum" }],
    "sensor.sunrise": ["homeassistant.TimeSensor@1", "Sunrise", {}],
    "binary_sensor.hall": ["homeassistant.MotionSensor@1", "Hall motion", {}],
    "binary_sensor.door": ["homeassistant.ContactSensor@1", "Front door", {}],
    "binary_sensor.smoke": ["homeassistant.BinarySensor@1", "Smoke", { kind: "smoke" }],
    "event.remote": ["homeassistant.ButtonSensor@1", "Remote", {}],
    "event.desk_1": ["homeassistant.ButtonSensor@1", "BILRESA dual button Button (1)", { device: "BILRESA dual button" }],
    "event.desk_2": ["homeassistant.ButtonSensor@1", "BILRESA dual button Button (2)", { device: "BILRESA dual button" }],
    "input_button.party": ["homeassistant.Button@1", "Party", {}],
    "cover.blind": ["homeassistant.PositionCover@1", "Blind", {}],
    "cover.gate": ["homeassistant.Cover@1", "Gate", {}],
    "climate.living": ["homeassistant.Thermostat@1", "Living room", {}],
  });
  await until(() => at("connection outs.leftOut")?.sun === 1);
  expect(at("connection outs.leftOut")).toEqual({ "hidden or for setup": 5, lock: 1, alarm_control_panel: 1, sun: 1 });
  // Lamps of all sorts are found as lamps.
  const lamps = user.discover("Lamp@1");
  await until(() => lamps.objects.length === 2);
});

test.concurrent("values are read and converted, and follow what happens", async () => {
  const { home, at } = await connected({ include: { locks: true, alarms: true } });
  await until(() => at("sensor.outside outs.temperature") === 10);
  await until(() => at("sensor.washer outs.power") === 1234.5);
  await until(() => at("sensor.sunrise outs.time") === Date.parse("2026-12-14T07:31:00Z"));
  await until(() => at("climate.living outs.target") === 21 && at("climate.living outs.action") === "heating");
  await until(() => at("lock.door outs.locked") === true && at("alarm_control_panel.home outs.state") === "disarmed");
  await until(() => at("binary_sensor.door outs.open") === false);

  home.set("binary_sensor.door", "on");
  home.set("sensor.outside", "unknown");
  home.set("light.kitchen", "on", { color_mode: "xy", rgb_color: [255, 0, 16], brightness: 128 });
  await until(() => at("binary_sensor.door outs.open") === true);
  await until(() => at("sensor.outside outs.temperature") === null);
  await until(() => at("light.kitchen outs.color") === "#ff0010" && at("light.kitchen outs.brightness") === 50);
  await until(() => at("light.kitchen outs.colorTemperature") === null);
  home.forget("light.kitchen", "brightness");
  await until(() => at("light.kitchen outs.brightness") === null);
});

test.concurrent("it tells what an entity was earlier, in the units of the port", async () => {
  const home = new FakeHome();
  const { user } = await connected({}, home);
  const start = 1_765_627_200_000;
  const at = (minute: number) => start + minute * 60_000;
  home.past.set("sensor.outside", [
    ...[[-60, "32"], [10, "50"], [20, "unavailable"], [30, "50"], [40, "unknown"], [50, "68"]].map(([minute, state]) => ({
      ...{ time: at(minute as number), state: state as string },
    })),
  ]);
  const { outs, ins } = user.object("plugin-homeassistant/sensor.outside") as any;
  expect(ins).toBeDefined();
  const { entries, next } = await outs.temperature.history({ from: at(0), to: at(60) });
  expect(next).toBe("");
  expect(entries.map((entry: any) => ("gap" in entry ? [entry.from, entry.to] : [entry.time, entry.value]))).toEqual([
    [at(0), 0],
    [at(10), 10],
    [at(20), at(30)],
    [at(30), 10],
    [at(40), null],
    [at(50), 20],
  ]);
  // What was true at a time.
  expect((await outs.temperature.history({ last: 1, to: at(15) })).entries).toMatchObject([{ value: 10 }]);
  expect((await outs.temperature.history({ last: 2, to: at(60) })).entries).toMatchObject([{ value: null }, { value: 20 }]);

  // The values of a lamp are not in its state, and the same value twice is told once.
  home.past.set("light.hall", [
    { time: at(1), state: "on", attributes: { brightness: 255 } },
    { time: at(2), state: "on", attributes: { brightness: 255, effect: "x" } },
    { time: at(3), state: "off", attributes: { brightness: null } },
  ]);
  const lampOuts = user.object("plugin-homeassistant/light.hall").port("outs.brightness");
  expect((await lampOuts.history({ from: at(0), to: at(5) })).entries).toMatchObject([
    { time: at(1), value: 100 },
    { time: at(3), value: 0 },
  ]);
  const pressed = user.object("plugin-homeassistant/event.remote").port("events.single");
  await expect(pressed.history({ last: 1 })).rejects.toMatchObject({ code: "no_history" });
});

test.concurrent("nothing is changed when it starts", async () => {
  const home = new FakeHome();
  home.set("light.hall", "on", { color_mode: "brightness", brightness: 77 });
  const { at } = await connected({}, home);
  await until(() => at("light.hall ins.on") === true && at("light.hall ins.brightness") === 30);
  await until(() => at("climate.living ins.target") === 21 && at("cover.blind ins.position") === 100);
  await Bun.sleep(400);
  expect(home.calls).toEqual([]);
});

test.concurrent("lamps are controlled with few commands", async () => {
  const { home, user, at } = await connected();
  const { ins, calls } = lamp(user, "light.hall");
  // It waits until the lamp is turned on.
  await ins.brightness!.set(20);
  await Bun.sleep(350);
  expect(home.calls).toEqual([]);
  expect(at("light.hall ins.brightness") ?? 20).toBe(20);
  await ins.on!.set(true);
  await until(() => at("light.hall outs.on") === true && at("light.hall outs.brightness") === 20);
  expect(home.calls.splice(0)).toEqual([
    { domain: "light", service: "turn_on", entity: "light.hall", data: { brightness: 51 } },
  ]);

  // Only the newest value, while Home Assistant is busy.
  home.delayMs = 50;
  for (let percent = 21; percent <= 60; percent++) await ins.brightness!.set(percent);
  await until(() => at("light.hall outs.brightness") === 60);
  expect(home.calls.splice(0).map(({ data }) => data.brightness)).toEqual([54, 153]);

  await Promise.all([calls.toggle!(), calls.toggle!()]);
  await until(() => home.calls.length === 2);
  expect(home.calls.splice(0).map(({ service }) => service)).toEqual(["turn_off", "turn_on"]);
  await calls.identify!();
  expect(home.calls.splice(0)).toMatchObject([{ service: "turn_on", data: { flash: "short" } }]);
  await Bun.sleep(400);
  expect(home.calls).toEqual([]);
});

test.concurrent("a lamp is white or has a colour, and the last wish counts", async () => {
  const { home, user, at } = await connected();
  const { ins } = lamp(user, "light.kitchen");
  await ins.color!.set("#ff0000");
  await ins.colorTemperature!.set(2000);
  await ins.on!.set(true);
  await until(() => at("light.kitchen outs.colorTemperature") === 2202);
  // Warmer than this lamp can be.
  expect(home.calls.splice(0)).toMatchObject([{ service: "turn_on", data: { color_temp_kelvin: 2202 } }]);
  await until(() => at("light.kitchen outs.color") === null);
  // The old wish for red is gone, so red can be asked for again.
  await until(() => at("light.kitchen ins.color") === null && at("light.kitchen ins.colorTemperature") === 2202);
  await ins.color!.set("#ff0000");
  await until(() => at("light.kitchen outs.color") === "#ff0000");
  expect(home.calls).toMatchObject([{ data: { rgb_color: [255, 0, 0] } }]);
});

test.concurrent("the inputs follow what is changed at the wall", async () => {
  const { home, user, at } = await connected();
  const { ins, calls } = lamp(user, "light.hall");
  await ins.on!.set(true);
  await until(() => at("light.hall outs.on") === true);
  home.calls.length = 0;
  home.set("light.hall", "off", { brightness: null, color_mode: null });
  await until(() => at("light.hall ins.on") === false);
  // It gives no light, but is asked for the same brightness when it is turned on.
  await until(() => at("light.hall outs.brightness") === 0 && at("light.hall ins.brightness") !== undefined);
  expect(at("light.hall ins.brightness")).toBe(100);
  // The same wish as before works again.
  await ins.on!.set(true);
  await until(() => at("light.hall outs.on") === true);
  expect(home.calls.splice(0)).toHaveLength(1);

  // So does the call, also before the input has followed.
  home.set("light.hall", "off", { brightness: null, color_mode: null });
  await until(() => at("light.hall outs.on") === false);
  await calls.toggle!();
  await until(() => at("light.hall outs.on") === true);
  expect(home.calls.splice(0)).toHaveLength(1);

  // A lamp that does not do what it is asked to.
  home.isDeaf = true;
  await ins.on!.set(false);
  await until(() => at("light.hall ins.on") === false);
  await until(() => at("light.hall ins.on") === true);
  await Bun.sleep(400);
  expect(home.calls).toHaveLength(1);
});

test.concurrent("a switch can be linked to a lamp, and a sensor to a lamp in another system", async () => {
  const { home, hub, user, at } = await connected();
  void hub;
  const own = await user.share("Switchable@1", { key: "own" });
  own.ins.on.onChange((on) => own.outs.on.set(on));
  await user.link("plugin-homeassistant/binary_sensor.door#outs.open", "user/own#ins.on");
  await user.link("user/own#outs.on", "plugin-homeassistant/light.cellar#ins.on");
  home.set("binary_sensor.door", "on");
  await until(() => at("light.cellar outs.on") === true);
  home.set("binary_sensor.door", "off");
  await until(() => at("light.cellar outs.on") === false);
  expect(home.calls.map(({ service }) => service)).toEqual(["turn_on", "turn_off"]);
});

test.concurrent("a button switches a lamp once for each press", async () => {
  const { home, user, at } = await connected();
  const events: string[] = [];
  const remote = lamp(user, "event.remote");
  for (const name of ["single", "double", "long"]) remote.events[name]!.subscribe(() => events.push(name));
  remote.events.happened!.subscribe(({ type }) => events.push(type));
  await user.link("plugin-homeassistant/event.remote#events.single", "plugin-homeassistant/light.hall#calls.toggle");
  await Bun.sleep(50);
  // What was pressed before is not told again.
  expect(events).toEqual([]);

  home.press("event.remote", "initial_press");
  home.press("event.remote", "short_release", {}, Date.now() + 1);
  await until(() => at("light.hall outs.on") === true);
  home.press("event.remote", "long_press", {}, Date.now() + 2);
  await until(() => events.includes("long"));
  expect(events).toEqual(["initial_press", "short_release", "single", "long_press", "long"]);
  // Another attribute changes, but nobody has pressed it.
  const { state } = home.states.get("event.remote")!;
  home.set("event.remote", state, { friendly_name: "Remote 2" });

  // Pressed while there was no connection, which is too late when it is back.
  events.length = 0;
  home.states.set("event.remote", {
    state: new Date(Date.now() - 60_000).toISOString(),
    attributes: { ...home.states.get("event.remote")!.attributes, event_type: "short_release" },
  });
  home.disconnect();
  await until(() => at("connection outs.status") === "connecting");
  await until(() => at("connection outs.status") === "connected");
  await Bun.sleep(50);
  expect(events).toEqual([]);
  // A button that sleeps, and is only there when it is pressed.
  home.set("event.remote", "unavailable");
  home.press("event.remote", "short_release");
  await until(() => events.includes("single") && home.calls.length >= 2);
  expect(home.calls.map(({ service }) => service)).toEqual(["turn_on", "turn_off"]);
});

test.concurrent("a button gets its new name at once, and keeps its links", async () => {
  const { home, user, at } = await connected();
  await user.link("plugin-homeassistant/event.desk_1#events.single", "plugin-homeassistant/light.hall#calls.toggle");
  const all = user.discover("homeassistant.ButtonSensor");
  const find = (name: string) => all.objects.find((object) => object.name === name);
  await until(() => find("BILRESA dual button Button (1)"));
  home.renameDevice("d3", "OfficeRedSwitch");
  home.devices.find(({ id }) => id === "d3")!.area_id = "hall";
  home.registryChanged();
  await until(() => find("OfficeRedSwitch Button (1)") && find("OfficeRedSwitch Button (2)"));
  await until(() => find("OfficeRedSwitch Button (1)")!.labels.room === "Hall");
  expect(find("OfficeRedSwitch Button (1)")!.labels).toEqual({ device: "OfficeRedSwitch", room: "Hall" });
  home.press("event.desk_1", "multi_press_1");
  await until(() => at("light.hall outs.on") === true);
});

test.concurrent("a Matter button also tells whether it is down", async () => {
  const { home, user, at } = await connected();
  const events: string[] = [];
  lamp(user, "event.desk_1").events.happened!.subscribe(({ type }) => events.push(type));
  await until(() => at("event.desk_1 outs.position") === 0 && at("event.desk_1 outs.down") === false);
  home.set("sensor.desk_position_1", "1");
  await until(() => at("event.desk_1 outs.position") === 1 && at("event.desk_1 outs.down") === true);
  home.press("event.desk_1", "long_press");
  await until(() => events.length === 1);
  home.set("sensor.desk_position_1", "0");
  await until(() => at("event.desk_1 outs.down") === false);
  // The other button of the device has no such entity, or it has not been enabled.
  expect(at("event.desk_2 outs.position") ?? null).toBeNull();
  expect(events).toEqual(["long_press"]);
});

test.concurrent("a button in Home Assistant can be pressed from both sides", async () => {
  const { home, user, at } = await connected();
  let count = 0;
  const party = lamp(user, "input_button.party");
  party.events.pressed!.subscribe(() => count++);
  await Bun.sleep(20);
  await party.calls.press!();
  await until(() => count === 1 && at("input_button.party outs.time") > 0);
  expect(home.calls).toEqual([{ domain: "input_button", service: "press", entity: "input_button.party", data: {} }]);
  home.set("input_button.party", new Date(Date.now() + 5).toISOString());
  await until(() => count === 2);
});

test.concurrent("buttons of different makes are understood in the same way", () => {
  const read = (event_types: string[], events: [string, number?][], device_class: string | undefined = "button") => {
    const kind = kindOf("event.x", { state: "unknown", attributes: { event_types, device_class } })!;
    const told = events.flatMap(([event_type, multi_press_count]) =>
      kind.events!({ state: "", attributes: { event_type, multi_press_count } }).map(({ event }) => event),
    );
    return told.filter((event) => event !== "happened");
  };
  const shelly = ["btn_down", "btn_up", "single_push", "double_push", "triple_push", "long_push"];
  expect(read(shelly, shelly.map((type) => [type]))).toEqual(["single", "double", "long"]);
  const matter = ["multi_press_1", "multi_press_2", "long_press", "long_release"];
  expect(read(matter, matter.map((type) => [type]))).toEqual(["single", "double", "long"]);
  const standard = ["press_start", "press_end", "long_press_start", "long_press_end", "multi_press_end"];
  const all: [string, number?][] = [...standard.map((type): [string] => [type]), ["multi_press_end", 1], ["multi_press_end", 2]];
  expect(read(standard, all)).toEqual(["single", "long", "double"]);
  expect(read(["multi_press_end"], [["multi_press_end", 1]])).toEqual(["single"]);
  expect(read(["ring"], [["ring"]], "doorbell")).toEqual(["single"]);
  const motion = kindOf("event.x", { state: "unknown", attributes: { event_types: ["motion"], device_class: "motion" } })!;
  expect([motion.type, motion.label]).toEqual(["homeassistant.EventSensor@1", "motion"]);
});

test.concurrent("covers and thermostats are controlled, and problems are told", async () => {
  const { home, user, at, log } = await connected();
  const blind = lamp(user, "cover.blind");
  await blind.ins.position!.set(40);
  await until(() => at("cover.blind outs.position") === 40);
  // It is on its way, and the wish is kept until it is there.
  home.isDeaf = true;
  await blind.ins.position!.set(0);
  home.set("cover.blind", "closing", { current_position: 30 });
  await Bun.sleep(400);
  expect(await blind.ins.position!.get()).toBe(0);
  home.set("cover.blind", "open", { current_position: 10 }); // somebody stopped it
  await until(() => at("cover.blind ins.position") === 10);
  home.isDeaf = false;

  const gate = lamp(user, "cover.gate");
  await gate.calls.open!();
  await until(() => at("cover.gate outs.state") === "open");
  await expect(gate.calls.stop!()).rejects.toThrow("does not support");

  const { ins } = lamp(user, "climate.living");
  await ins.target!.set(22.5);
  await until(() => at("climate.living outs.target") === 22.5);
  await ins.target!.set(35);
  await until(() => at("climate.living ins.target") === 22.5 && log.some((text) => text.includes("Accepted range")));
  await ins.mode!.set("off");
  await until(() => at("climate.living outs.mode") === "off");
});

test.concurrent("without a connection, values are stale and calls fail, until it is back", async () => {
  const { home, user, at, isStale, log } = await connected();
  const { ins, calls } = lamp(user, "light.hall");
  await until(() => at("light.hall outs.on") === false && at("sensor.washer outs.power"));
  home.set("sensor.washer", "unavailable");
  await until(() => isStale("sensor.washer outs.power"));
  expect(at("sensor.washer outs.power")).toBe(1234.5);

  home.token = "another";
  home.disconnect();
  await until(() => isStale("light.hall outs.on"));
  await until(() => at("connection outs.status") === "refused");
  await until(() => at("connection outs.error")?.includes("Invalid access token"));
  await expect(calls.toggle!()).rejects.toThrow("cannot be reached");
  await ins.on!.set(true);
  const { attempts } = home;
  await Bun.sleep(300);
  // It could get this machine blocked.
  expect(home.attempts).toBe(attempts);
  expect(home.calls).toEqual([]);
  expect(log.join()).not.toContain(TOKEN);
});

test.concurrent("it connects again by itself, and shows what has changed since", async () => {
  const { home, at, user, isStale } = await connected();
  await until(() => at("light.hall outs.on") === false);
  home.states.get("light.hall")!.state = "on";
  home.states.get("light.hall")!.attributes.brightness = 255;
  home.disconnect();
  await until(() => at("light.hall outs.on") === true && !isStale("light.hall outs.on"));
  await until(() => at("connection outs.status") === "connected" && at("light.hall ins.on") === true);
  expect(home.calls).toEqual([]);
  await lamp(user, "light.hall").ins.on!.set(false);
  await until(() => at("light.hall outs.on") === false);
});

test.concurrent("a connection that is dead without telling is noticed", async () => {
  // An answer must come within half of this, also when all other tests run at the same time.
  const { home, at } = await connected({ pingMs: 600 });
  home.isSilent = true;
  await until(() => at("connection outs.status") === "connecting");
  await until(() => at("connection outs.error")?.includes("does not answer"));
  // It has connected again, and nobody heard its first question either.
  await until(() => home.ignored > 1);
  home.isSilent = false;
  await until(() => at("connection outs.status") === "connected");
});

test.concurrent("entities are added and removed while it runs", async () => {
  const { home, user, isStale, at } = await connected({ goneMs: 300 });
  const all = user.discover("*");
  const has = (id: string) => all.objects.some((object) => object.id === `plugin-homeassistant/${id}`);
  await until(() => has("switch.pump") && has("light.hall"));
  home.set("switch.new", "off", { friendly_name: "New" });
  await until(() => has("switch.new"));
  // It cannot be seen yet what this is.
  home.set("light.later", "unavailable", { friendly_name: "Later", restored: true });
  await Bun.sleep(50);
  expect(has("light.later")).toBeFalse();
  home.set("light.later", "on", { supported_color_modes: ["brightness"], brightness: 3 });
  await until(() => has("light.later"));

  // Somebody hides it.
  home.entities.find(({ ei }) => ei === "switch.pump")!.hb = true;
  home.registryChanged();
  await until(() => !has("switch.pump"));

  // It is away for a moment, such as when Home Assistant reads its settings again, and then for good.
  const hall = home.states.get("light.hall")!;
  await until(() => at("light.hall outs.on") === false);
  home.remove("light.hall");
  await until(() => isStale("light.hall outs.on"));
  home.set("light.hall", hall.state, hall.attributes);
  await until(() => !isStale("light.hall outs.on"));
  await Bun.sleep(400);
  expect(has("light.hall")).toBeTrue();
  home.remove("light.hall");
  await until(() => !has("light.hall"));
});

test.concurrent("a home with many devices is shared quickly", async () => {
  const home = new FakeHome();
  for (let index = 0; index < 2000; index++) {
    home.set(`sensor.many_${index}`, String(index), { device_class: "temperature", unit_of_measurement: "°C" });
  }
  const startedAt = Date.now();
  const { at } = await start({}, home);
  await until(() => at("connection outs.entities") > 2000);
  expect(Date.now() - startedAt).toBeLessThan(5000);
  await until(() => at("sensor.many_1999 outs.temperature") === 1999);
});

test.concurrent("addresses can be written in several ways", () => {
  for (const [text, address] of [
    ["192.168.1.10", "ws://192.168.1.10:8123/api/websocket"],
    [" http://192.168.1.10/ ", "ws://192.168.1.10:8123/api/websocket"],
    ["http://home.lan:80", "ws://home.lan/api/websocket"],
    ["http://home.lan:8124/api/", "ws://home.lan:8124/api/websocket"],
    ["https://home.example.com", "wss://home.example.com/api/websocket"],
    ["https://example.com/ha/", "wss://example.com/ha/api/websocket"],
  ]) {
    expect(apiAddress(text!)).toBe(address!);
  }
  expect(() => apiAddress("ftp://home")).toThrow("http://");
  expect(() => apiAddress("")).toThrow("not an address");
});

test.concurrent("units are converted, and unusual ones are shown as they are", () => {
  const read = (state: string, device_class: string, unit_of_measurement: string) => {
    const entity = { state, attributes: { device_class, unit_of_measurement } };
    const kind = kindOf("sensor.x", entity)!;
    return [kind.type, kind.read(entity)];
  };
  expect(read("3.6", "energy", "MJ")).toEqual(["homeassistant.EnergySensor@1", { energy: 1 }]);
  expect(read("1.1", "power", "kW")).toEqual(["homeassistant.PowerSensor@1", { power: 1100 }]);
  expect(read("5", "energy", "thm")).toEqual(["homeassistant.NumberSensor@1", { value: 5, unit: "thm" }]);
  expect(read("300.15", "temperature", "K")).toEqual(["TemperatureSensor@1", { temperature: 27 }]);
  const entity = { state: "heat", attributes: { temperature: 70, current_temperature: 68 } };
  const thermostat = kindOf("climate.x", entity, {}, "°F")!;
  expect(thermostat.read(entity)).toMatchObject({ target: 21.11, temperature: 20 });
  expect(thermostat.plan!({ target: 21.11 }, entity, true).commands[0]!.data).toEqual({ temperature: 70 });
});

test.concurrent("values that only differ by rounding are the same", () => {
  expect(isSame("brightness", 33.3, 33)).toBeTrue();
  expect(isSame("brightness", 33, 35)).toBeFalse();
  expect(isSame("colorTemperature", 2700, 2702)).toBeTrue();
  expect(isSame("color", "#804040", "#ff8080")).toBeTrue();
  expect(isSame("color", "#ff0000", "#00ff00")).toBeFalse();
  expect(isSame("on", true, undefined)).toBeFalse();
});

/** With a camera, which is only an object if somebody has chosen that. */
async function withCamera(): Promise<Trial> {
  const home = new FakeHome();
  home.set("camera.door", "idle", { friendly_name: "Door" });
  return await connected({ include: { cameras: true } }, home);
}

test.concurrent("a camera is found as a VideoSource", async () => {
  const { user } = await withCamera();
  const found = user.discover("VideoSource");
  await until(() => found.objects.length === 1);
  expect(found.objects[0]!.id).toBe("plugin-homeassistant/camera.door");
});

test.concurrent("a camera is only asked for pictures while somebody watches", async () => {
  const { home, user, at } = await withCamera();
  await until(() => at("camera.door outs.error") === "");
  await Bun.sleep(50);
  expect(home.pictures).toBe(0);
  const seen: Picture[] = [];
  const started = Date.now();
  const stop = user.object("plugin-homeassistant/camera.door").port("outs.video").listen((picture: Picture) => seen.push(picture));
  await until(() => seen.length === 3);
  // Not faster than 5 each second, also if the camera is.
  expect(Date.now() - started).toBeGreaterThanOrEqual(380);
  expect(seen.map(({ format, data }) => [format, data.length])).toEqual([["jpeg", 678], ["jpeg", 678], ["jpeg", 678]]);
  expect(seen[0]!.data).not.toEqual(seen[1]!.data);
  stop();
  await Bun.sleep(50);
  const before = home.pictures;
  await Bun.sleep(450);
  expect(home.pictures).toBe(before);
});

test.concurrent("it tells why there are no pictures, and goes on when there are", async () => {
  const { home, user, at } = await withCamera();
  home.pictureStatus = 500;
  let count = 0;
  user.object("plugin-homeassistant/camera.door").port("outs.video").listen(() => count++);
  await until(() => at("camera.door outs.error")?.includes("500"));
  home.pictureStatus = 200;
  await until(() => count > 0 && at("camera.door outs.error") === "");
  home.set("camera.door", "unavailable");
  await until(() => at("camera.door outs.error")?.includes("cannot reach"));
  await Bun.sleep(50);
  const before = home.pictures;
  await Bun.sleep(300);
  expect(home.pictures).toBe(before);
  home.set("camera.door", "idle");
  await until(() => home.pictures > before && at("camera.door outs.error") === "");
});

test.concurrent("a refused token is not tried again for pictures", async () => {
  const { home, user, at } = await withCamera();
  home.token = "another";
  const camera = user.object("plugin-homeassistant/camera.door").port("outs.video");
  const stop = camera.listen(() => {});
  await until(() => at("camera.door outs.error")?.includes("does not allow"));
  await Bun.sleep(1200);
  expect(home.pictures).toBe(1);
  stop();
  await Bun.sleep(50);
  camera.listen(() => {});
  await until(() => home.pictures === 2);
});

test.concurrent("cameras are left out until somebody chooses them", async () => {
  const home = new FakeHome();
  home.set("camera.door", "idle", { friendly_name: "Door" });
  const { at } = await connected({}, home);
  await until(() => at("connection outs.leftOut")?.camera === 1);
});

test("pictures are at the same address as the connection", () => {
  expect(httpAddress("192.168.1.10")).toBe("http://192.168.1.10:8123/api");
  expect(httpAddress("https://home.example.com/")).toBe("https://home.example.com/api");
});
