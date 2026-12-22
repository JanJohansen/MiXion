// Step 2 of docs/archive/STEPS.md: objects in one process.

import { afterEach, describe, expect, test } from "bun:test";
import { createHub, type TypeDef } from "../src";
import { cleanUp, connect, createBroker, errorCode, settle, until, warnings } from "./helpers";

afterEach(cleanUp);

const valueOps = ["value", "patch", "event"];

describe("sharing and discovery", () => {
  test("two components in one page find each other by type", async () => {
    const hub = createHub();
    const lamp = await hub.share("Lamp@1", { key: "ceiling", labels: { room: "kitchen" } });
    lamp.ins.on.onChange((on) => lamp.outs.on.set(on));

    const seen: unknown[] = [];
    hub.discover("Switchable@1", { where: { room: "kitchen" } }).on("added", (found) => {
      found.outs.on.subscribe((on, { stale }) => seen.push([on, stale]));
      void found.ins.on.set(true);
    });
    await until(() => seen.length === 2);
    expect(seen).toEqual([[null, false], [true, false]]);
    hub.close();
  });

  test("a query can filter on type, version, labels, tags, parent and id", async () => {
    const hub = connect(createBroker(), "me");
    await hub.defineType({ name: "x.Lamp", version: 1, extends: "Lamp@1" });
    await hub.defineType({ name: "x.Lamp", version: 2 });
    await hub.share("Lamp@1", { key: "a", labels: { room: "kitchen", floor: "1" } });
    await hub.share("x.Lamp@1", { key: "b", labels: { room: "hall" }, parent: "me/a" });
    await hub.share("x.Lamp@2", { key: "c" });
    await hub.share("Switchable@1", { key: "d", internal: true });

    const find = async (...args: Parameters<typeof hub.discover>) => {
      const found = hub.discover(...args);
      await found.ready;
      found.stop();
      return found.objects.map(({ id }) => id.slice(3)).sort().join("");
    };
    expect(await find("*")).toBe("abc");
    expect(await find("*", { internal: true })).toBe("abcd");
    expect(await find("Lamp@1")).toBe("ab");
    expect(await find("Switchable")).toBe("ab");
    expect(await find("x.Lamp")).toBe("bc");
    expect(await find("x.Lamp@2")).toBe("c");
    expect(await find("Lam")).toBe("");
    expect(await find("*", { where: { room: "kitchen" } })).toBe("a");
    expect(await find("*", { where: { room: "kitchen", floor: "2" } })).toBe("");
    expect(await find("*", { tags: ["light"] })).toBe("ab");
    expect(await find("*", { parent: "me/a" })).toBe("b");
    expect(await find("*", { id: "me/c" })).toBe("c");
  });

  test("an object whose type is unknown is used through describe() only", async () => {
    const broker = createBroker();
    const owner = connect(broker, "owner");
    const type = await owner.defineType({
      name: "acme.Pump",
      version: 1,
      ins: { speed: { type: "number", min: 0, max: 10, default: 2 } },
      outs: { flow: "number" },
      calls: { flush: { args: { seconds: "integer" }, result: { litres: "number" } } },
    });
    const pump = await owner.share(type, { key: "pump" });
    pump.ins.speed.onChange((speed) => pump.outs.flow.set((speed ?? 0) * 3));
    pump.calls.flush.handle(({ seconds }) => ({ litres: seconds * 2 }));

    const user = connect(broker, "user");
    const found = user.discover("*");
    await found.ready;
    const object = found.objects[0]!;
    const def = await object.describe();

    const [speed] = Object.entries(def.ins).find(([, port]) => port.type === "number")!;
    await object.port(`ins.${speed}`).set((def.ins[speed] as { max: number }).max);
    const [flow] = Object.keys(def.outs);
    expect(await object.port(`outs.${flow!}`).get()).toBe(30);
    const [call, { args }] = Object.entries(def.calls)[0]!;
    const given = Object.fromEntries(Object.keys(args).map((name) => [name, 4]));
    expect(await object.port(`calls.${call}`)(given)).toEqual({ litres: 8 });
  });

  test("keys are unique, and an object can be removed and shared again", async () => {
    const hub = connect(createBroker());
    const lamp = await hub.share("Lamp@1", { key: "a" });
    expect(await errorCode(hub.share("Lamp@1", { key: "a" }))).toBe("object_exists");
    const found = hub.discover("Lamp@1");
    await found.ready;
    await lamp.remove();
    await until(() => found.objects.length === 0);
    await hub.share("Lamp@1", { key: "a" });
    expect(await errorCode(hub.share("x.Unknown@1"))).toBe("type_unknown");
  });

  test("an older program's object lists the ports that it lacks", async () => {
    const broker = createBroker();
    const [older, newer] = [connect(broker, "older"), connect(broker, "newer")];
    const oldDef: TypeDef = { name: "acme.Lamp", version: 1, extends: "Switchable@1" };
    await older.defineType(oldDef);
    await older.share("acme.Lamp@1", { key: "lamp" });
    const found = newer.discover("acme.Lamp@1");
    await found.ready;
    expect(found.objects[0]!.has("calls.identify")).toBeTrue();

    await newer.defineType({ ...oldDef, calls: { identify: {} } });
    await newer.share("acme.Lamp@1", { key: "lamp" });
    await until(() => found.objects.length === 2 && !found.objects[0]!.has("calls.identify"));
    expect(found.objects.map((object) => object.descriptor.missing)).toEqual([["calls.identify"], []]);
  });
});

describe("values", () => {
  test("an object with no subscribers causes no value traffic", async () => {
    const broker = createBroker();
    const [owner, user] = [connect(broker, "owner"), connect(broker, "user")];
    const lamp = await owner.share("Lamp@1", { key: "lamp" });
    const demand: boolean[] = [];
    lamp.outs.brightness.onDemand(({ active }) => demand.push(active));
    const found = user.discover("Lamp@1");
    await found.ready;

    const change = async () => {
      owner.log.length = user.log.length = 0;
      for (let i = 1; i <= 10; i++) lamp.outs.brightness.set((lamp.outs.brightness.value ?? 0) + 1);
      lamp.events.overheated.emit({ temperature: 90 });
      await settle();
      return [...owner.log, ...user.log].filter(({ op }) => valueOps.includes(op)).length;
    };
    expect(await change()).toBe(0);
    const stop = [1, 2].map(() => found.objects[0]!.outs.brightness.subscribe(() => {}));
    await settle();
    expect(await change()).toBe(20); // once from the owner, and once to the user
    for (const item of stop) item();
    await settle();
    expect(await change()).toBe(0);
    expect(demand).toEqual([true, false]);
  });

  test("the owner is asked once, however many subscribers there are", async () => {
    const broker = createBroker();
    const owner = connect(broker, "owner");
    const lamp = await owner.share("Lamp@1", { key: "lamp" });
    const values: unknown[] = [];
    for (let i = 0; i < 5; i++) {
      connect(broker).object("owner/lamp", "Lamp@1").outs.on.subscribe((on) => values.push(on));
    }
    await until(() => values.length === 5);
    owner.log.length = 0;
    lamp.outs.on.set(true);
    await until(() => values.length === 10);
    expect(owner.log.filter(({ op }) => valueOps.includes(op))).toHaveLength(1);
    expect(values.slice(5)).toEqual([true, true, true, true, true]);
  });

  test("invalid values are refused, with the reason", async () => {
    const broker = createBroker();
    const lamp = await connect(broker, "owner").share("Lamp@1", { key: "lamp" });
    expect(() => lamp.outs.brightness.set(101)).toThrow("at most 100");
    const { ins, calls } = connect(broker).object("owner/lamp", "Lamp@1");
    expect(await errorCode(ins.brightness.set(-1))).toBe("invalid_value");
    expect(ins.brightness.set(-1)).rejects.toThrow("at least 0");
    expect(lamp.ins.brightness.value).toBe(100);
    expect(await errorCode(calls.identify())).toBe("not_implemented");
  });

  test("its owner can rename an object, and everything that uses it stays", async () => {
    const broker = createBroker();
    const owner = connect(broker, "owner");
    const user = connect(broker);
    const lamp = await owner.share("Lamp@1", { key: "lamp", name: "Lamp", labels: { room: "hall" } });
    const inKitchen: string[] = [];
    const found = user.discover("Lamp@1");
    user.discover("Lamp@1", { where: { room: "kitchen" } }).on("added", ({ name }) => inKitchen.push(name));
    await until(() => found.objects.length === 1);
    const seen: boolean[] = [];
    found.objects[0]!.outs.on.subscribe((on) => seen.push(on!));
    await lamp.rename({ name: "Ceiling", labels: { room: "kitchen" } });
    await until(() => found.objects[0]!.name === "Ceiling" && inKitchen.length === 1);
    expect(lamp.name).toBe("Ceiling");
    lamp.outs.on.set(true);
    await until(() => seen.includes(true));
    await lamp.rename({ name: "Ceiling 2" });
    expect(lamp.labels).toEqual({ room: "kitchen" });
    expect(await errorCode(user.request({ op: "rename", object: "owner/lamp", name: "x" }))).toBe("denied");
  });

  test("an object can have a description, which its owner can change and remove", async () => {
    const broker = createBroker();
    const owner = connect(broker, "owner");
    const lamp = await owner.share("Lamp@1", { key: "lamp", description: "Above the table" });
    await owner.share("Lamp@1", { key: "other", description: "" });
    const found = connect(broker).discover("Lamp@1");
    await found.ready;
    const seen = () => found.objects.map(({ descriptor }) => ("description" in descriptor ? descriptor.description : "none"));
    expect(seen()).toEqual(["Above the table", "none"]);
    await lamp.rename({ name: "Ceiling" });
    await lamp.rename({ description: "Above the sofa" });
    await until(() => seen()[0] === "Above the sofa");
    expect([lamp.name, lamp.descriptor.description]).toEqual(["Ceiling", "Above the sofa"]);

    owner.disconnect(); // It is shared again as it was last.
    await until(() => !found.objects[0]?.online);
    await until(() => found.objects.length === 2 && found.objects.every(({ online }) => online));
    expect([seen(), found.objects[0]!.name]).toEqual([["Above the sofa", "none"], "Ceiling"]);
    await lamp.rename({ description: "" });
    await until(() => seen()[0] === "none");
    expect("description" in lamp.descriptor).toBeFalse();
    expect(await errorCode(owner.request({ op: "rename", object: "owner/lamp", description: 1 } as never))).toBe("invalid_value");
  });

  test("the texts of a type stay while a client that has registered it is connected (DESIGN 4.5)", async () => {
    const broker = createBroker();
    const def = (description: string): TypeDef => ({ name: "acme.Plug", version: 1, description });
    const text = () => broker.types.get("acme.Plug@1")!.description;
    const [first, second, user] = [connect(broker, "first"), connect(broker, "second"), connect(broker)];
    const told: (string | undefined)[] = [];
    user.types.watch(({ id, description }) => id === "acme.Plug@1" && told.push(description));
    await first.defineType(def("A plug"));
    await second.defineType(def("Plug"));
    expect(text()).toBe("A plug");
    expect(warnings.splice(0)).toEqual(["acme.Plug@1: is known with other descriptions, labels or icons, which are kept"]);
    await second.defineType(def("A plug")); // The same text is no problem.

    // The second one has registered it too, so a third changes nothing when the first is gone.
    first.close();
    await connect(broker, "third").defineType(def("Something else"));
    expect(text()).toBe("A plug");
    expect(warnings.splice(0)).toHaveLength(1);

    // A plugin has been updated, and connects before anybody has noticed that it was gone.
    const alone = createBroker();
    await connect(alone, "plugin").defineType(def("Plug"));
    await connect(alone, "plugin").defineType(def("A plug that measures"));
    expect(alone.types.get("acme.Plug@1")!.description).toBe("A plug that measures");
    await until(() => told.length > 0);
    expect(told).toEqual(["A plug"]);
  });

  test("its owner can give an object another type, and what both have goes on (DESIGN 7.4)", async () => {
    const broker = createBroker();
    const owner = connect(broker, "owner");
    const user = connect(broker, "user");
    const define = (version: number, ins: object, events: object = {}) =>
      owner.defineType({ name: "acme.Board", version, ins: { page: "number", ...ins }, events } as never) as Promise<string>;
    const board = (await owner.share(await define(1, { note: "string" }), { key: "board", persist: true })) as any;
    const seen = user.object("owner/board") as any;
    const pages: [number, boolean][] = [];
    const notes: [string, boolean][] = [];
    seen.ins.page.subscribe((value: number, { stale }: any) => pages.push([value, stale]));
    seen.ins.note.subscribe((value: string, { stale }: any) => notes.push([value, stale]));
    await seen.ins.page.set(1);
    await seen.ins.note.set("hello");
    const source = (await owner.share(await owner.defineType({ name: "acme.Source", version: 1, outs: { text: "string", page: "number" } }), { key: "source" })) as any;
    await user.link("owner/source#outs.text", "owner/board#ins.note");
    await user.link("owner/source#outs.page", "owner/board#ins.page");
    const problems = new Map<string, unknown>();
    user.links.watch(({ to, problem }) => void problems.set(to, problem?.code));

    // After a compatible addition, the object has the new ports at once.
    await define(1, { note: "string" }, { pressed: {} });
    expect(Object.keys(board.definition.events)).toEqual(["pressed"]);
    let pressed = 0;
    seen.events.pressed.subscribe(() => pressed++);
    await until(() => owner.log.some((message) => message.op === "subscribe" && (message.ports as string[]).includes("events.pressed")));
    board.events.pressed.emit();
    await until(() => pressed === 1);

    // One that lacks a port.
    await board.retype(await define(2, {}, { pressed: {} }));
    expect((await seen.describe()).id).toBe("acme.Board@2");
    await until(() => problems.get("owner/board#ins.note") === "link_mismatch");
    expect(problems.get("owner/board#ins.page")).toBeUndefined();
    await until(() => notes.at(-1)?.[1] === true);
    expect(broker.storedValues("owner/board")).toEqual({ "ins.page": 1 });
    source.outs.page.set(2);
    source.outs.text.set("later");
    await until(() => pages.at(-1)?.[0] === 2);
    expect(board.ins.page.value).toBe(2);

    // The port comes back, and its link works again.
    await board.retype(await define(3, { note: "string" }));
    await until(() => board.ins.note.value === "later" && notes.at(-1)?.[0] === "later");

    expect(await errorCode(board.retype(await owner.defineType({ name: "acme.Board", version: 4, ins: { page: "string" } })))).toBe("type_conflict");
    expect(board.definition.id).toBe("acme.Board@3");
    expect(await errorCode(board.retype("acme.Board@9"))).toBe("type_unknown");
    expect(await errorCode(user.request({ op: "retype", object: "owner/board", type: "acme.Board@1" }))).toBe("denied");

    // It has the new type also after a lost connection.
    const found = user.discover("acme.Board@3");
    await found.ready;
    owner.disconnect();
    await until(() => found.objects[0]?.descriptor.online === false);
    await until(() => found.objects[0]?.descriptor.online === true);
    expect(found.objects.length).toBe(1);
    const told = (owner.log as any[]).filter(({ op }) => op === "type.define" || op === "share").slice(-7);
    expect(told.findIndex(({ type }) => type === "acme.Board@3")).toBeGreaterThan(told.findIndex(({ def }) => def?.version === 3));
  });

  test("setting null gives the default, and starting values can be given", async () => {
    const broker = createBroker();
    const starting = { ins: { brightness: 5 }, outs: { on: true } };
    const lamp = await connect(broker, "owner").share("Lamp@1", { key: "lamp", ...starting });
    expect(lamp.outs.on.value).toBeTrue();
    expect(lamp.ins.brightness.value).toBe(5);
    await connect(broker).object("owner/lamp", "Lamp@1").ins.brightness.set(null);
    expect(lamp.ins.brightness.value).toBe(100);
  });

  test("two people can edit different parts of the same struct or map", async () => {
    const broker = createBroker();
    const owner = connect(broker, "owner");
    const type = await owner.defineType({
      name: "x.Notes",
      version: 1,
      ins: { notes: { type: "map", items: { type: "struct", fields: { text: "string", done: "boolean" } } } },
    });
    const object = await owner.share(type, { key: "n", ins: { notes: { a: { text: "A", done: false } } } });
    const [one, two] = [1, 2].map(() => connect(broker).object("owner/n", type).ins.notes);
    await Promise.all([one!.patch({ a: { done: true } }), two!.patch({ b: { text: "B", done: false } })]);
    expect(object.ins.notes.value).toEqual({
      a: { text: "A", done: true },
      b: { text: "B", done: false },
    });
    expect(await errorCode(one!.patch({ a: { text: null } }))).toBe("invalid_value");
    await one!.patch({ a: null });
    expect(Object.keys(object.ins.notes.value!)).toEqual(["b"]);
  });

  test("when the owner goes offline, the last value is kept and marked stale", async () => {
    const broker = createBroker({ removeAfterMs: 20 });
    const [owner, user] = [connect(broker, "owner"), connect(broker, "user")];
    const lamp = await owner.share("Lamp@1", { key: "lamp" });
    lamp.outs.on.set(true);
    const found = user.discover("Lamp@1");
    const log: unknown[] = [];
    found.on("added", (object) => {
      log.push("added");
      object.outs.on.subscribe((on, { stale }) => log.push([on, stale]));
    });
    found.on("changed", ({ online }) => log.push(online ? "online" : "offline"));
    await until(() => log.length === 2);

    owner.disconnect();
    await until(() => log.length === 4);
    expect(log).toEqual(["added", [true, false], "offline", [true, true]]);
    expect(await errorCode(user.object("owner/lamp", "Lamp@1").ins.on.set(false))).toBe("offline");

    lamp.outs.on.set(false); // while disconnected
    await until(() => log.some((item) => Array.isArray(item) && item[0] === false));
    expect(log.slice(4).filter((item) => typeof item !== "string").at(-1)).toEqual([false, false]);
  });
});

describe("links", () => {
  async function setUp() {
    const broker = createBroker();
    const owner = connect(broker, "owner");
    const user = connect(broker, "user");
    const type = await owner.defineType({
      name: "x.Knob",
      version: 1,
      outs: { on: "boolean", value: "number" },
      events: { pressed: { data: { times: "integer" } } },
    });
    const knob = await owner.share(type, { key: "knob" });
    const lamp = await connect(broker, "lamps").share("Lamp@1", { key: "lamp" });
    return { broker, owner, user, knobType: type, knob, lamp, remote: user.object("lamps/lamp", "Lamp@1") };
  }

  test("a linked input can be set by hand, and follows the link again at its next change", async () => {
    const { user, knob, lamp, remote } = await setUp();
    const link = await user.link(knob.outs.on, remote.ins.on);
    const overridden: boolean[] = [];
    link.on("changed", (info) => overridden.push(info.overridden));
    const causes: unknown[] = [];
    lamp.ins.on.onChange((on, { by, source }) => causes.push([on, by.client, source]));

    knob.outs.on.set(true);
    await until(() => lamp.ins.on.value === true);
    await remote.ins.on.set(false);
    expect(lamp.ins.on.value).toBe(false);
    knob.outs.on.set(false);
    knob.outs.on.set(true);
    await until(() => lamp.ins.on.value === true);
    expect(causes).toEqual([
      [true, "user", "owner/knob#outs.on"],
      [false, "user", undefined],
      [true, "user", "owner/knob#outs.on"],
    ]);
    await until(() => overridden.at(-1) === false);
    expect(overridden).toEqual([false, true, false]);

    await link.remove();
    knob.outs.on.set(false);
    await settle();
    expect(lamp.ins.on.value).toBe(true);
  });

  test("an exclusive link refuses setting by hand", async () => {
    const { user, knob, remote } = await setUp();
    const link = await user.link(knob.outs.on, remote.ins.on, { exclusive: true });
    expect(await errorCode(remote.ins.on.set(true))).toBe("port_linked");
    await link.remove();
    expect(await errorCode(remote.ins.on.set(true))).toBe("no error");
  });

  test("links must fit, and an input has only one", async () => {
    const { user, knob, remote } = await setUp();
    expect(await errorCode(user.link(knob.outs.value, remote.ins.on))).toBe("link_mismatch");
    expect(await errorCode(user.link(knob.outs.on, "lamps/lamp#ins.missing"))).toBe("not_found");
    await user.link(knob.outs.on, remote.ins.on);
    expect(await errorCode(user.link(knob.outs.on, remote.ins.on))).toBe("port_linked");
  });

  test("a value outside the range is refused, and the link shows the problem", async () => {
    const { user, knob, lamp, remote } = await setUp();
    const link = await user.link(knob.outs.value, remote.ins.brightness);
    const problems: unknown[] = [];
    link.on("changed", ({ problem }) => problems.push(problem?.code ?? null));
    knob.outs.value.set(50);
    await until(() => lamp.ins.brightness.value === 50);
    knob.outs.value.set(500);
    await until(() => problems.at(-1) === "invalid_value");
    expect(lamp.ins.brightness.value).toBe(50);
    knob.outs.value.set(60);
    await until(() => lamp.ins.brightness.value === 60);
    await until(() => problems.at(-1) === null);
  });

  test("an event can make a call", async () => {
    const { broker, user, knob } = await setUp();
    const owner = connect(broker, "bells");
    const type = await owner.defineType({
      name: "x.Bell",
      version: 1,
      calls: { ring: { args: { times: "integer", loud: { type: "boolean", default: true } } } },
    });
    const bell = await owner.share(type, { key: "bell" });
    const rings: unknown[] = [];
    bell.calls.ring.handle((args, { by, source }) => void rings.push([args, by.client, source]));
    await user.link(knob.events.pressed, bell.calls.ring);
    knob.events.pressed.emit({ times: 3 });
    await until(() => rings.length > 0);
    expect(rings).toEqual([[{ times: 3, loud: true }, "user", "owner/knob#events.pressed"]]);
  });

  test("the stale flag follows a value through a link", async () => {
    const { owner, user, knob, lamp, remote } = await setUp();
    await user.link(knob.outs.on, remote.ins.on);
    knob.outs.on.set(true);
    await until(() => lamp.ins.on.value === true);
    const seen: boolean[] = [];
    remote.ins.on.subscribe((_, { stale }) => seen.push(stale));
    await until(() => seen.length === 1);
    owner.disconnect();
    await until(() => lamp.ins.on.stale);
    await until(() => !lamp.ins.on.stale); // it reconnects
    await until(() => seen.length === 3);
    expect(seen).toEqual([false, true, false]);
    expect(lamp.ins.on.value).toBe(true);
  });

  test("an input with `multi` gets each value with its source", async () => {
    const { broker, owner, user, knobType, knob } = await setUp();
    const type = await owner.defineType({
      name: "x.And",
      version: 1,
      ins: { inputs: { type: "boolean", multi: true } },
      outs: { result: "boolean" },
    });
    const and = await connect(broker, "flow").share(type, { key: "and" });
    and.ins.inputs.onChange(() =>
      and.outs.result.set([...and.ins.inputs.sources.values()].every(({ value }) => value === true)),
    );
    const other = await owner.share(knobType, { key: "other" });
    knob.outs.on.set(true);
    other.outs.on.set(true);
    const link = await user.link(knob.outs.on, and.ins.inputs);
    await user.link(other.outs.on, and.ins.inputs);
    await until(() => and.ins.inputs.sources.size === 2);
    expect(and.outs.result.value).toBe(true);
    other.outs.on.set(false);
    await until(() => and.outs.result.value === false);
    await link.remove();
    await until(() => and.ins.inputs.sources.size === 1);
  });

  test("links survive that either end is away", async () => {
    const broker = createBroker({ removeAfterMs: 1 });
    const [a, b, user] = [connect(broker, "a"), connect(broker, "b"), connect(broker, "user")];
    const from = await a.share("Switchable@1", { key: "x" });
    const to = await b.share("Switchable@1", { key: "x" });
    await user.link(from.outs.on, to.ins.on);
    from.outs.on.set(true);
    await until(() => to.ins.on.value === true);
    b.close();
    await Bun.sleep(10);
    from.outs.on.set(false);
    const found = user.discover("Switchable");
    await found.ready;
    expect(found.objects.map(({ id, online }) => [id, online])).toEqual([["a/x", true], ["b/x", false]]);
    const again = await connect(broker, "b").share("Switchable@1", { key: "x" });
    await until(() => again.ins.on.value === false);
  });
});

describe("identity", () => {
  test("every set and call shows the identity behind it", async () => {
    const broker = createBroker();
    const lamp = await connect(broker, "owner").share("Lamp@1", { key: "lamp" });
    const seen: string[] = [];
    lamp.ins.on.onChange((_, { by }) => seen.push(`set by ${by.client}`));
    lamp.calls.identify.handle((_, { by }) => void seen.push(`called by ${by.client}`));
    for (const uid of ["tablet", "agent"]) {
      const remote = connect(broker, uid).object("owner/lamp", "Lamp@1");
      await remote.ins.on.set(uid === "tablet");
      await remote.calls.identify();
    }
    expect(seen).toEqual([
      "set by tablet",
      "called by tablet",
      "set by agent",
      "called by agent",
    ]);
  });

  test("a client cannot claim to be somebody else", async () => {
    const broker = createBroker();
    const lamp = await connect(broker, "owner").share("Lamp@1", { key: "lamp" });
    let by = "";
    lamp.ins.on.onChange((_, cause) => (by = cause.by.client));
    const message = { op: "set", object: "owner/lamp", port: "ins.on", value: true, by: { client: "admin" } };
    await connect(broker, "thief").request(message as never);
    expect(by).toBe("thief");
  });
});

describe("offers", () => {
  test("objects are created on request, with their settings, and can be removed", async () => {
    const broker = createBroker();
    const [flow, user] = [connect(broker, "flow"), connect(broker, "user")];
    const type = await flow.defineType({
      name: "x.Double",
      version: 1,
      ins: { input: { type: "number", default: 0 } },
      outs: { output: "number" },
    });
    const removed: string[] = [];
    await flow.offer(type, { label: "Double", category: "Math" }, (node, { by }) => {
      const update = () => node.outs.output.set((node.ins.input.value ?? 0) * 2);
      node.ins.input.onChange(update);
      update();
      return () => removed.push(`${node.id} by ${by.client}`);
    });
    const offers: string[] = [];
    user.offers.watch(({ label, category }) => offers.push(`${category}/${label}`));
    await until(() => offers.length === 1);
    expect(offers).toEqual(["Math/Double"]);

    const one = await user.create(type, { ins: { input: 4 } });
    const two = await user.create(type, { key: "evening.double", name: "Evening" });
    expect([await one.outs.output.get(), await two.outs.output.get()]).toEqual([8, 0]);
    expect([two.id, two.name, two.descriptor.created]).toEqual(["flow/evening.double", "Evening", true]);
    await one.ins.input.set(5);
    expect(await one.outs.output.get()).toBe(10);

    await two.remove();
    expect(removed).toEqual(["flow/evening.double by user"]);
    expect(await errorCode(user.create(type, { ins: { input: "4" } }))).toBe("invalid_value");
    expect(await errorCode(user.create("Lamp@1"))).toBe("not_found");
  });

  test("only objects from an offer can be removed by others", async () => {
    const broker = createBroker();
    await connect(broker, "owner").share("Lamp@1", { key: "lamp" });
    expect(await errorCode(connect(broker).object("owner/lamp").remove())).toBe("denied");
  });
});

test("a failing call gives its message to the caller", async () => {
  const broker = createBroker();
  const lamp = await connect(broker, "owner").share("Lamp@1", { key: "lamp" });
  lamp.calls.identify.handle(() => {
    throw new Error("The relay is stuck");
  });
  const call = connect(broker).object("owner/lamp", "Lamp@1").calls.identify();
  expect(call).rejects.toThrow("The relay is stuck");
  expect(await errorCode(call)).toBe("failed");
});

test("a listener that fails does not stop the others", async () => {
  const hub = connect(createBroker(), "me");
  const lamp = await hub.share("Lamp@1", { key: "lamp" });
  let last: unknown;
  lamp.ins.on.onChange(() => {
    throw new Error("broken");
  });
  lamp.ins.on.onChange((on) => (last = on));
  await hub.object("me/lamp", "Lamp@1").ins.on.set(true);
  expect(last).toBe(true);
  expect(warnings.splice(0).join()).toContain("broken");
});

test("an event listener is not called when the owner goes offline", async () => {
  const broker = createBroker();
  const [owner, user] = [connect(broker, "owner"), connect(broker, "user")];
  const lamp = await owner.share("Lamp@1", { key: "lamp" });
  const events: unknown[] = [];
  user.object("owner/lamp", "Lamp@1").events.overheated.subscribe((data) => events.push(data));
  await settle();
  lamp.events.overheated.emit({ temperature: 90 });
  await settle();
  owner.disconnect();
  await settle();
  expect(events).toEqual([{ temperature: 90 }]);
});

test("a link does not send null for an output that has never been set", async () => {
  const broker = createBroker();
  const hub = connect(broker, "owner");
  const [from, to] = [
    await hub.share("Switchable@1", { key: "from" }),
    await hub.share("Switchable@1", { key: "to", ins: { on: true } }),
  ];
  await hub.link(from.outs.on, to.ins.on);
  await settle();
  expect(to.ins.on.value).toBe(true);
  from.outs.on.set(false);
  await settle();
  expect(to.ins.on.value).toBe(false);
  from.outs.on.set(null); // Somebody has decided this one.
  await settle();
  expect(to.ins.on.value).toBe(null);
});

test("removing an object through any handle runs its clean-up", async () => {
  const hub = connect(createBroker(), "owner");
  let removed = 0;
  await hub.offer("Lamp@1", {}, () => () => removed++);
  const lamp = await hub.create("Lamp@1", { key: "a" });
  await lamp.remove();
  expect(removed).toBe(1);
  await hub.create("Lamp@1", { key: "a" }); // The id is free again.
  await hub.object("owner/a").remove();
  expect(removed).toBe(2);
});

test("an input with several links knows about a source that is offline", async () => {
  const broker = createBroker({ removeAfterMs: 5 });
  const [sensor, hub] = [connect(broker, "sensor"), connect(broker, "owner")];
  const type = await hub.defineType({
    name: "acme.All",
    version: 1,
    ins: { input: { type: "boolean", multi: true } },
  });
  const a = await sensor.share("Switchable@1", { key: "a" });
  await hub.share("Switchable@1", { key: "keep" });
  const first = await hub.share(type, { key: "first" });
  await hub.link(a.outs.on, first.ins.input); // keeps "sensor/a" known while it is offline
  sensor.close();
  await settle();
  const all = await hub.share(type, { key: "all" });
  let updates = 0;
  all.ins.input.onUpdate(() => updates++);
  await hub.link("sensor/a#outs.on", all.ins.input);
  await settle();
  expect([...all.ins.input.sources]).toEqual([["sensor/a#outs.on", { value: null, stale: true }]]);
  expect(updates).toBe(1);
});

test("a value that arrives before there is a listener is not lost", async () => {
  const broker = createBroker();
  const [owner, user] = [connect(broker, "owner"), connect(broker, "user")];
  const lamp = await owner.share("Lamp@1", { key: "lamp", ins: { brightness: 50 } });
  await user.object(lamp.id).ins.on!.set(true);
  const heard: unknown[] = [];
  lamp.ins.on.onChange((on, { by }) => heard.push(`${on} by ${by.client}`));
  lamp.ins.on.onChange(() => heard.push("second"));
  lamp.ins.brightness.onChange((value) => heard.push(value));
  await settle();
  expect(heard).toEqual(["true by user"]);
  await user.object(lamp.id).ins.on!.set(false);
  expect(heard).toEqual(["true by user", "false by user", "second"]);
});
