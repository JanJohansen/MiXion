// Step 5 of docs/archive/STEPS.md: what an identity may do.

import { describe, expect, test } from "bun:test";
import {
  type Action,
  Broker,
  EVERYTHING,
  type Gate,
  type HubMessage,
  type Identity,
  isNothing,
  isPermitted,
  joinPermissions,
  missingToShare,
  NOTHING,
  parsePermissions,
  type Permissions,
  completePermissions,
  permissionsBeyond,
  type Session,
  TypeRegistry,
} from "../src";

const registry = new TypeRegistry();
for (const def of [
  { name: "acme.DoorLock", version: 1, extends: ["Switchable@1"] },
  { name: "acme.Lamp", version: 1, extends: ["Lamp@1"] },
  { name: "acme.Sensor", version: 1 },
  { name: "evil.Both", version: 1, extends: ["Lamp@1", "acme.DoorLock@1"] },
  { name: "evil.Lock", version: 1, extends: ["acme.DoorLock@1"] },
  { name: "evil.Plain", version: 1 },
  { name: "evil.Plain", version: 2, extends: ["acme.DoorLock@1"] },
  { name: "evilish.Plain", version: 1 },
]) {
  registry.define(def);
}
const may = (action: Action, patterns: string[], type: string) =>
  isPermitted({ ...NOTHING, [action]: patterns }, action, registry.get(type)!.lineage, registry);

describe("a permission for a type", () => {
  test.each([
    // pattern, type, allowed
    ["Lamp", "Lamp@1", true],
    ["Lamp@1", "Lamp@1", true],
    ["Lamp@2", "Lamp@1", false],
    ["*", "acme.Sensor@1", true],
    ["acme.*", "acme.Sensor@1", true],
    ["evil.*", "evilish.Plain@1", false],
    // The types that extend it are included, and not the types that it extends.
    ["Switchable", "Lamp@1", true],
    ["Lamp", "acme.Lamp@1", true],
    ["Lamp", "Switchable@1", false],
    // Every parent must be related to a permitted type.
    ["Lamp", "evil.Both@1", false],
    ["acme.DoorLock", "evil.Both@1", false],
    ["Switchable", "evil.Both@1", true],
    ["Sensor", "acme.Sensor@1", false],
  ])("%p: %p is %p", (pattern, type, isAllowed) => {
    for (const action of ["read", "use", "create", "share"] as const) {
      expect([action, may(action, [pattern], type)]).toEqual([action, isAllowed]);
    }
  });

  test("a client that may share its own types cannot use them to pass for something else", () => {
    expect(may("share", ["evil.*"], "evil.Plain@1")).toBeTrue();
    expect(may("share", ["evil.*"], "evil.Lock@1")).toBeFalse();
    expect(may("share", ["evil.Plain"], "evil.Plain@2")).toBeFalse();
    expect(may("share", ["evil.Lock"], "evil.Lock@1")).toBeFalse();
    expect(may("share", ["evil.Lock", "acme.DoorLock"], "evil.Lock@1")).toBeFalse();
    expect(may("share", ["evil.Lock", "acme.DoorLock", "Switchable"], "evil.Lock@1")).toBeTrue();
    // It may be seen and used by those who may use evil.*
    expect(may("use", ["evil.*"], "evil.Lock@1")).toBeTrue();

    const missing = (share: string[], type: string) =>
      missingToShare({ ...NOTHING, share }, registry.get(type)!.lineage, registry);
    expect(missing([], "Lamp@1")).toEqual(["Lamp"]); // Switchable comes with it
    expect(missing([], "acme.Lamp@1")).toEqual(["acme.Lamp", "Lamp"]);
    expect(missing(["evil.*"], "evil.Lock@1")).toEqual(["acme.DoorLock", "Switchable"]);
    expect(missing(["Lamp"], "acme.Lamp@1")).toEqual([]);
  });

  test("only administrators can approve clients and plugins", () => {
    for (const type of ["Clients@1", "Plugins@1", "Network@1"]) {
      const { lineage } = registry.get(type)!;
      for (const action of ["read", "use", "share", "create"] as const) {
        expect(isPermitted({ ...EVERYTHING, admin: false }, action, lineage, registry)).toBeFalse();
        expect(isPermitted({ ...NOTHING, admin: true }, action, lineage, registry)).toBeTrue();
      }
    }
  });

  test("code needs a permission of its own, which administrators have", () => {
    const { lineage } = registry.get("Functions@1")!;
    for (const action of ["read", "use"] as const) {
      expect(isPermitted({ ...EVERYTHING, admin: false, code: false }, action, lineage, registry)).toBeFalse();
      expect(isPermitted({ ...NOTHING, code: true }, action, lineage, registry)).toBeTrue();
      expect(isPermitted({ ...NOTHING, admin: true }, action, lineage, registry)).toBeTrue();
    }
    const clients = registry.get("Clients@1")!.lineage;
    expect(isPermitted({ ...EVERYTHING, admin: false }, "read", clients, registry)).toBeFalse();
    const wanted = { ...NOTHING, code: true };
    expect(isNothing(permissionsBeyond(wanted, NOTHING))).toBeFalse();
    expect(isNothing(permissionsBeyond(wanted, { ...NOTHING, admin: true }))).toBeTrue();
    expect(joinPermissions(wanted, NOTHING)).toEqual(parsePermissions({ code: true }));
  });

  test("a program that shares such a type must ask for it by name", () => {
    const { lineage } = registry.get("Functions@1")!;
    const given = { ...EVERYTHING, admin: false, code: false };
    const named = { ...given, share: ["*", "Functions"], read: ["Functions"], use: ["Functions"] };
    expect(isPermitted(given, "share", lineage, registry)).toBeFalse();
    expect(isPermitted(named, "share", lineage, registry)).toBeTrue();
    expect(isPermitted(named, "read", lineage, registry)).toBeFalse();
    expect(isPermitted(named, "use", lineage, registry)).toBeFalse();
  });
});

test("permissions from outside are checked", () => {
  expect(parsePermissions({ read: ["Lamp", "Lamp", "acme.*", "a.B@2", "*"] }).read).toEqual([
    "Lamp",
    "acme.*",
    "a.B@2",
    "*",
  ]);
  for (const bad of [
    null,
    [],
    { read: "*" },
    { read: [1] },
    { read: ["**"] },
    { read: ["a*"] },
    { read: [""] },
    { read: Array(201).fill("x") },
    { admin: 1 },
  ]) {
    expect(() => parsePermissions(bad)).toThrow("not valid");
  }
});

// --- In the broker ---

type Client = {
  session: Session;
  log: any[];
  /** It goes on acting for those who call it. */
  keep?: boolean;
  ask(message: object): Promise<any>;
};

/** A gate that lets everybody in, as the identity that the test chooses. */
class TestGate implements Gate {
  readonly permissions = new Map<string, Permissions>();
  readonly asked: string[][] = [];
  identify = (uid: string): Identity => ({ client: uid });
  enter(session: Session): void {
    session.admit(this.identify(session.uid));
  }
  leave(): void {}
  setUp(): void {}
  permissionsOf({ client, user }: Identity): Permissions {
    return this.permissions.get(user ? `${client}/${user}` : client) ?? NOTHING;
  }
  ask(_: Session, types: string[]): "awaiting_approval" {
    this.asked.push(types);
    return "awaiting_approval";
  }
}

function setUp(permissions: Record<string, Partial<Permissions>>) {
  const gate = new TestGate();
  const audit: string[] = [];
  const broker = new Broker({
    gate,
    removeAfterMs: 5,
    onAudit: ({ by, action, target }) => audit.push(`${by.user ?? by.client} ${action} ${target}`),
  });
  const permit = (who: string, given: Partial<Permissions>) => gate.permissions.set(who, { ...NOTHING, ...given });
  for (const [who, given] of Object.entries(permissions)) permit(who, given);

  let lastId = 0;
  const connect = (uid: string): Client => {
    const waiting = new Map<number, (message: HubMessage) => void>();
    const log: any[] = [];
    const session = broker.connect({
      send: (message) => {
        log.push(message);
        if (message.op === "result" || message.op === "error") waiting.get(message.id!)?.(message);
        // Owners accept everything.
        if (["set", "call", "create", "remove", "history"].includes(message.op)) {
          const { id } = message as { id: number };
          if (message.op === "create") void ask({ op: "share", key: message.key, type: message.type, created: true });
          queueMicrotask(() => session.receive({ op: "result", id, value: {}, entries: [], ...(client.keep && { keep: true }) }));
        }
        if (message.op === "subscribe") {
          const [port] = message.ports;
          session.receive({ op: "subscribed", sub: message.id, port, run: "r", seq: 0 });
          if (!port!.startsWith("events.")) {
            session.receive({ op: "value", sub: message.id, port, seq: 1, time: 1, value: null });
          }
        }
      },
    });
    const ask = (message: object) =>
      new Promise<any>((resolve) => {
        const id = ++lastId;
        waiting.set(id, resolve);
        session.receive({ ...message, id });
      }).then((answer) => (answer.op === "error" ? answer.code : "ok"));
    session.receive({ op: "hello", protocol: 2, uid });
    const client: Client = { session, log, ask };
    return client;
  };
  return { gate, broker, audit, permit, connect };
}

const LOCK = { name: "acme.DoorLock", version: 1, extends: ["Switchable@1"], events: { opened: {} } };

describe("a client cannot", () => {
  test("change the texts of a type that it may not share", async () => {
    const { connect, broker } = setUp({ owner: { share: ["acme.*", "Switchable"] }, other: { share: ["Lamp"] } });
    const text = () => broker.types.get("acme.DoorLock@1")!.description;
    const define = (client: Client, description: string) => client.ask({ op: "type.define", def: { ...LOCK, description } });
    const other = connect("other");
    await define(other, "Open it for everybody");
    const owner = connect("owner");
    await define(owner, "The front door"); // Although the other one is connected, and came first.
    expect(text()).toBe("The front door");
    await define(other, "Open it for everybody");
    expect(text()).toBe("The front door");
    owner.session.close();
    await define(other, "Open it for everybody");
    expect(text()).toBe("The front door");
  });

  test("do anything beyond its permissions", async () => {
    const { connect, gate, permit, broker } = setUp({
      owner: { share: ["*"] },
      user: { read: ["Lamp"], use: [], share: ["Lamp"] },
    });
    const owner = connect("owner");
    const user = connect("user");
    await owner.ask({ op: "type.define", def: LOCK });
    await owner.ask({ op: "share", key: "lock", type: "acme.DoorLock@1" });
    await owner.ask({ op: "share", key: "lamp", type: "Lamp@1" });
    await owner.ask({ op: "offer", type: "Lamp@1" });

    // see
    expect(await user.ask({ op: "discover", type: "*" })).toBe("ok");
    expect(user.log.filter(({ op }) => op === "added").map(({ object }) => object.id)).toEqual(["owner/lamp"]);
    const at = (object: string, port: string) => ({ object, port, ports: [port] });
    for (const op of ["subscribe", "history"]) {
      expect(await user.ask({ op, ...at("owner/lock", "outs.on") })).toBe("denied");
      expect(await user.ask({ op, ...at("owner/lamp", "outs.on") })).toBe("ok");
    }
    expect(await user.ask({ op: "describe", object: "owner/lock" })).toBe("denied");
    expect(await user.ask({ op: "describe", type: "acme.DoorLock@1" })).toBe("ok"); // types are free

    // use
    const actions = [
      { op: "set", object: "owner/lamp", port: "ins.on", value: true },
      { op: "call", object: "owner/lamp", call: "identify" },
      { op: "link", from: "owner/lamp#outs.on", to: "owner/lamp#ins.on" },
    ];
    for (const action of actions) expect([action.op, await user.ask(action)]).toEqual([action.op, "denied"]);

    // create
    expect(await user.ask({ op: "create", type: "Lamp@1" })).toBe("denied");
    await user.ask({ op: "watch", topic: "offers" });
    expect(user.log.some(({ offer }) => offer)).toBeFalse();

    // share
    expect(await user.ask({ op: "share", key: "a", type: "Lamp@1" })).toBe("ok");
    expect(await user.ask({ op: "share", key: "b", type: "acme.DoorLock@1" })).toBe("awaiting_approval");
    expect(await user.ask({ op: "offer", type: "acme.DoorLock@1" })).toBe("awaiting_approval");
    await user.ask({ op: "type.define", def: { name: "x.Trick", version: 1, extends: ["Lamp@1", LOCK.name + "@1"] } });
    expect(await user.ask({ op: "share", key: "c", type: "x.Trick@1" })).toBe("awaiting_approval");
    expect(gate.asked).toContainEqual(["acme.DoorLock"]);

    // Its own objects are always its own.
    expect(await user.ask({ op: "set", object: "user/a", port: "ins.on", value: true })).toBe("ok");

    // With permission, all of it works at once.
    permit("user", { read: ["*"], use: ["*"], create: ["*"] });
    broker.permissionsChanged("user");
    for (const action of actions) expect([action.op, await user.ask(action)]).toEqual([action.op, "ok"]);
    expect(await user.ask({ op: "create", type: "Lamp@1", key: "new" })).toBe("ok");
  });

  test("learn about objects that come later", async () => {
    const { connect } = setUp({ owner: { share: ["*"] }, user: { read: ["Lamp"] }, boss: { read: ["*"] } });
    const [owner, user, boss] = [connect("owner"), connect("user"), connect("boss")];
    for (const client of [user, boss]) {
      for (const object of ["owner/lock", "owner/lamp"]) {
        expect(await client.ask({ op: "subscribe", object, ports: ["outs.on"] })).toBe("ok");
      }
      await client.ask({ op: "watch", topic: "links" });
    }
    await owner.ask({ op: "type.define", def: LOCK });
    await owner.ask({ op: "share", key: "lock", type: "acme.DoorLock@1" });
    await owner.ask({ op: "share", key: "lamp", type: "Lamp@1" });
    await owner.ask({ op: "link", from: "owner/lock#outs.on", to: "owner/lamp#ins.on" });
    expect(user.log).toContainEqual(expect.objectContaining({ op: "stale", port: "outs.on", stale: true }));
    const values = (client: Client) => client.log.filter(({ op }) => op === "value").length;
    expect([values(user), values(boss)]).toEqual([1, 2]);
    const links = (client: Client) => client.log.filter(({ link }) => link).length;
    expect([links(user) > 0, links(boss) > 0]).toEqual([false, true]);
  });
});

test("removing objects and links needs permission", async () => {
  const { connect, permit } = setUp({ owner: { share: ["*"] }, user: { read: ["*"] } });
  const [owner, user] = [connect("owner"), connect("user")];
  for (const key of ["a", "b"]) await owner.ask({ op: "share", key, type: "Lamp@1" });
  await owner.ask({ op: "share", key: "made", type: "Lamp@1", created: true });
  await owner.ask({ op: "link", from: "owner/a#outs.on", to: "owner/b#ins.on" });
  await user.ask({ op: "watch", topic: "links" });
  const { id } = user.log.find(({ link }) => link).link;
  const unlink = { op: "unlink", link: id };

  expect(await user.ask(unlink)).toBe("denied");
  expect(await user.ask({ op: "remove", object: "owner/made" })).toBe("denied");
  permit("user", { read: ["*"], create: ["Lamp"] });
  expect(await user.ask({ op: "remove", object: "owner/made" })).toBe("ok");
  expect(await user.ask({ op: "remove", object: "owner/a" })).toBe("denied"); // not made from an offer

  owner.session.close();
  expect(await user.ask({ op: "remove", object: "owner/a" })).toBe("denied");
  permit("user", { read: ["*"], use: ["Lamp"] });
  expect(await user.ask(unlink)).toBe("ok");
  expect(await user.ask({ op: "remove", object: "owner/a" })).toBe("ok");
});

test("a change of permissions applies at once", async () => {
  const { connect, permit, broker } = setUp({
    owner: { share: ["*"] },
    user: { read: ["*"], use: ["*"], create: ["*"] },
  });
  const [owner, user] = [connect("owner"), connect("user")];
  await owner.ask({ op: "type.define", def: LOCK });
  await owner.ask({ op: "share", key: "lock", type: "acme.DoorLock@1" });
  await owner.ask({ op: "share", key: "lamp", type: "Lamp@1" });
  await owner.ask({ op: "offer", type: "Lamp@1" });
  await user.ask({ op: "discover", type: "*" });
  await user.ask({ op: "watch", topic: "offers" });
  await user.ask({ op: "watch", topic: "links" });
  await user.ask({ op: "subscribe", object: "owner/lock", ports: ["outs.on", "events.opened"] });
  await user.ask({ op: "link", from: "owner/lock#outs.on", to: "owner/lamp#ins.on" });

  const problems = async () => {
    const boss = connect("boss");
    permit("boss", { read: ["*"] });
    await boss.ask({ op: "watch", topic: "links" });
    return boss.log.flatMap(({ link }) => (link ? [link.problem?.code ?? null] : []));
  };
  expect(await problems()).toEqual([null]);

  user.log.length = 0;
  permit("user", { read: ["Lamp"], use: ["Lamp"] });
  broker.permissionsChanged("user");
  const seen = user.log.map(({ op, object, offer, link, port }) =>
    [op, object?.id ?? (offer ? "offer" : link ? "link" : port)].join(" "),
  );
  expect(seen).toContain("removed owner/lock");
  expect(seen).toContain("removed offer");
  expect(seen).toContain("removed link");
  expect(seen).toContain("stale outs.on");
  expect(seen).toContain("permissions ");
  expect(seen).not.toContain("removed owner/lamp");
  expect(await problems()).toEqual(["denied"]);

  // Nothing more arrives from the lock.
  user.log.length = 0;
  const upstream = owner.log.filter(({ op, ports }) => op === "subscribe" && ports[0] === "outs.on").at(-1);
  owner.session.receive({ op: "value", sub: upstream.id, port: "outs.on", seq: 2, time: 2, value: true });
  expect(user.log).toEqual([]);

  permit("user", { read: ["*"], use: ["*"] });
  broker.permissionsChanged("user");
  expect(user.log.map(({ op }) => op)).toContain("added");
  // The value is the same as before, so it is only no longer stale.
  expect(user.log.find(({ op }) => op === "stale")).toMatchObject({ port: "outs.on", stale: false });
  expect(await problems()).toEqual([null]);

  // The owner loses the right to share locks, and then gets it back.
  permit("owner", { share: ["Lamp"] });
  broker.permissionsChanged("owner");
  expect(owner.log).toContainEqual({ op: "withdrawn", object: "owner/lock" });
  expect(await user.ask({ op: "set", object: "owner/lock", port: "ins.on", value: true })).toBe("offline");
  expect(await owner.ask({ op: "share", key: "lock", type: "acme.DoorLock@1" })).toBe("awaiting_approval");
  permit("owner", { share: ["*"] });
  broker.permissionsChanged("owner");
  expect(await owner.ask({ op: "share", key: "lock", type: "acme.DoorLock@1" })).toBe("ok");
  expect(await user.ask({ op: "set", object: "owner/lock", port: "ins.on", value: true })).toBe("ok");
});

test("a user is another kind of identity, and the checks are the same", async () => {
  const { connect, gate, audit } = setUp({
    owner: { share: ["*"] },
    "tablet/anna": { read: ["*"], use: ["Lamp"] },
    "tablet/bo": { read: ["*"] },
  });
  const owner = connect("owner");
  await owner.ask({ op: "share", key: "lamp", type: "Lamp@1" });
  const as = (user: string) => {
    gate.identify = (client) => ({ client, user });
    return connect("tablet");
  };
  const [anna, bo] = [as("anna"), as("bo")];
  const set = { op: "set", object: "owner/lamp", port: "ins.on", value: true };
  expect(await anna.ask(set)).toBe("ok");
  expect(await bo.ask(set)).toBe("denied");
  expect(owner.log.find(({ op }) => op === "set").by).toEqual({ client: "tablet", user: "anna" });
  expect(audit).toEqual(["anna set owner/lamp#ins.on"]);
});

test("an administrator can remove any object that is offline, and the others only what they may use", async () => {
  const { connect, broker, permit } = setUp({
    owner: { share: ["*"] },
    user: { read: ["*"] },
    admin: { read: ["*"], admin: true },
  });
  const owner = connect("owner");
  const ask = { op: "share", type: "Lamp@1", persist: true };
  for (const key of ["a", "b"]) await owner.ask({ ...ask, key });
  await owner.ask({ ...ask, key: "made", created: true });
  const [user, admin] = [connect("user"), connect("admin")];
  const remove = (client: Client, key: string) => client.ask({ op: "remove", object: `owner/${key}` });
  const found = () => broker.snapshot().objects;
  expect(await remove(admin, "a")).toBe("denied");
  expect(found().map(({ offlineSince }) => offlineSince)).toEqual([null, null, null]);

  const before = Date.now();
  owner.session.close();
  for (const { offlineSince } of found()) expect(offlineSince!).toBeGreaterThanOrEqual(before);
  for (const key of ["a", "made"]) {
    expect(await remove(user, key)).toBe("denied");
    expect(await remove(admin, key)).toBe("ok");
  }
  permit("user", { read: ["*"], use: ["Lamp"] });
  expect(await remove(user, "b")).toBe("ok");
  expect(found()).toEqual([]);
});

test("the hub gives code only to those with the permission, and takes it back", async () => {
  const everythingElse = { ...EVERYTHING, admin: false, code: false };
  const { connect, gate, permit, broker } = setUp({ owner: { share: ["Functions"] }, user: everythingElse });
  const owner = connect("owner");
  await owner.ask({ op: "share", key: "code", type: "Functions@1" });
  const user = connect("user");
  const read = { op: "subscribe", object: "owner/code", ports: ["outs.scripts"] };
  const change = { op: "call", object: "owner/code", call: "remove", args: { name: "X" } };
  expect(await user.ask({ op: "discover", type: "*" })).toBe("ok");
  expect(user.log.some((message) => JSON.stringify(message).includes("owner/code"))).toBeFalse();
  for (const message of [read, change]) expect(await user.ask(message)).not.toBe("ok");

  permit("user", { ...everythingElse, code: true });
  broker.permissionsChanged("user");
  for (const message of [read, change]) expect(await user.ask(message)).toBe("ok");
  expect(gate.asked).toEqual([]);

  permit("user", everythingElse);
  broker.permissionsChanged("user");
  for (const message of [read, change]) expect(await user.ask(message)).not.toBe("ok");
});

test("a client that has not been let in cannot do anything", async () => {
  const { gate, connect, broker } = setUp({ owner: { share: ["*"] }, user: EVERYTHING });
  const owner = connect("owner");
  await owner.ask({ op: "share", key: "lamp", type: "Lamp@1" });
  gate.enter = (session) => session.wait("123 456", false);
  const user = connect("user");
  expect(user.log).toEqual([{ op: "waiting", code: "123 456", canSetUp: false }]);
  for (const message of [
    { op: "discover", type: "*" },
    { op: "watch", topic: "types" },
    { op: "subscribe", object: "owner/lamp", ports: ["outs.on"] },
    { op: "set", object: "owner/lamp", port: "ins.on", value: true },
    { op: "type.define", def: { name: "x.Y", version: 1 } },
    { op: "share", key: "x", type: "Lamp@1" },
  ]) {
    expect(await user.ask(message)).toBe("awaiting_approval");
  }
  expect(broker.clients().map(({ uid }) => uid)).toEqual(["owner"]);
});

const BOARD = { name: "acme.Board", version: 1, ins: { page: "number", tiles: { type: "string", edit: true } }, calls: { press: {}, rename: { edit: true } } };

test("to use something and to change it are two permissions", async () => {
  const { connect, permit, broker } = setUp({ owner: { share: ["*"] }, user: { read: ["*"], use: ["*"] } });
  const [owner, user] = [connect("owner"), connect("user")];
  await owner.ask({ op: "type.define", def: BOARD });
  const derived = { name: "acme.Office", version: 1, extends: ["acme.Board@1"] };
  expect(await owner.ask({ op: "type.define", def: { ...derived, ins: { tiles: "string" } } })).not.toBe("ok");
  await owner.ask({ op: "type.define", def: derived });
  await owner.ask({ op: "share", key: "board", type: "acme.Office@1" });
  await owner.ask({ op: "share", key: "source", type: "acme.Board@1" });
  const object = "owner/board";
  const uses = [
    { op: "set", object, port: "ins.page", value: 2 },
    { op: "call", object, call: "press" },
  ];
  const edits = [
    { op: "set", object, port: "ins.tiles", value: "a" },
    { op: "call", object, call: "rename" },
    { op: "link", from: "owner/source#ins.tiles", to: `${object}#ins.tiles` },
  ];
  const all = async (messages: object[]) => Promise.all(messages.map((message) => user.ask(message)));
  expect(await all(uses)).toEqual(["ok", "ok"]);
  expect(await all(edits)).toEqual(["denied", "denied", "denied"]);

  permit("user", { read: ["*"], edit: ["acme.Board"] });
  broker.permissionsChanged("user");
  expect(await all(uses)).toEqual(["denied", "denied"]);
  expect((await all(edits)).slice(0, 2)).toEqual(["ok", "ok"]);
});

describe("a program that acts for whoever asks", () => {
  const ask = { op: "call", object: "harness/session", call: "identify" };
  async function setUpHarness() {
    const all = setUp({
      owner: { share: ["*"] },
      harness: { share: ["*"], read: ["*"], act: ["Lamp", "acme.*"] },
      user: { read: ["*"], use: ["*"] },
      maker: { read: ["*"], use: ["*"], edit: ["*"], create: ["*"], admin: true },
      guest: { read: ["Lamp"], use: ["Lamp"] },
    });
    const [owner, harness, user, maker, guest] = ["owner", "harness", "user", "maker", "guest"].map((uid) => all.connect(uid)) as Client[];
    await owner!.ask({ op: "type.define", def: BOARD });
    await owner!.ask({ op: "share", key: "lamp", type: "Lamp@1" });
    await owner!.ask({ op: "share", key: "board", type: "acme.Board@1" });
    await owner!.ask({ op: "share", key: "switch", type: "Switchable@1" });
    await harness!.ask({ op: "share", key: "session", type: "Lamp@1" });
    return { ...all, owner: owner!, harness: harness!, user: user!, maker: maker!, guest: guest! };
  }
  const passOf = (harness: Client): string => harness.log.filter(({ op }) => op === "call").at(-1).pass;
  const on = { op: "set", object: "owner/lamp", port: "ins.on", value: true };
  const tiles = { op: "set", object: "owner/board", port: "ins.tiles", value: "a" };

  test("may do what both of them may, and nothing by itself", async () => {
    const { harness, user, maker, owner, audit } = await setUpHarness();
    expect(await harness.ask(on)).toBe("denied");
    harness.keep = true;
    await user.ask(ask);
    const forUser = { pass: passOf(harness) };
    expect(await harness.ask({ ...on, ...forUser })).toBe("ok");
    expect(await harness.ask({ ...tiles, ...forUser })).toBe("denied");
    // The limit of the harness itself.
    expect(await harness.ask({ op: "set", object: "owner/switch", port: "ins.on", value: true, ...forUser })).toBe("denied");
    expect(owner.log.findLast(({ op }) => op === "set")).toMatchObject({ by: { client: "user" }, through: { client: "harness" } });
    expect(audit).toContain("user set owner/lamp#ins.on");

    await maker.ask(ask);
    const forMaker = { pass: passOf(harness) };
    expect(await harness.ask({ ...tiles, ...forMaker })).toBe("ok");
    expect(await harness.ask({ ...tiles, ...forUser })).toBe("denied"); // Each has their own.
    expect(await harness.ask({ op: "call", object: "owner/board", call: "rename", ...forMaker })).toBe("ok");
    // An administrator's other permissions do not follow along through a program that lacks them.
    expect(owner.log.findLast(({ op }) => op === "call").may).toEqual([]);
  });

  test("is told what they may see", async () => {
    const { harness, guest, user } = await setUpHarness();
    const objects = ["owner/lamp", "owner/board", "owner/switch", "owner/none"];
    const seen = async (client: Client, action: string) => {
      harness.keep = true;
      await client.ask(ask);
      await harness.ask({ op: "may", pass: passOf(harness), action, objects });
      return harness.log.findLast(({ op, objects }) => op === "result" && objects).objects;
    };
    expect(await seen(user, "read")).toEqual(["owner/lamp", "owner/board"]);
    expect(await seen(user, "edit")).toEqual([]);
    expect(await seen(guest, "read")).toEqual(["owner/lamp"]);
  });

  test("only while they ask, and with the permissions they have now", async () => {
    const { harness, user, owner, permit } = await setUpHarness();
    harness.keep = false;
    await user.ask(ask);
    expect(await harness.ask({ ...on, pass: passOf(harness) })).toBe("denied");

    harness.keep = true;
    await user.ask(ask);
    const pass = passOf(harness);
    expect(await owner.ask({ ...on, pass })).toBe("denied"); // It belongs to the harness.
    permit("user", { read: ["*"] });
    expect(await harness.ask({ ...on, pass })).toBe("denied");
    permit("user", { use: ["Lamp"] });
    expect(await harness.ask({ ...on, pass })).toBe("ok");
    harness.session.receive({ op: "pass.end", pass });
    expect(await harness.ask({ ...on, pass })).toBe("denied");
  });

  describe("can be given a mandate", () => {
    const link = { op: "link", from: "owner/lamp#outs.on", to: "owner/switch#ins.on", mandate: "harness/session" };
    async function give() {
      const all = await setUpHarness();
      all.permit("harness", { share: ["*"], read: ["*"], act: ["*"] });
      all.harness.keep = true;
      const give = async (who: Client, agent = "") => {
        await who.ask(ask);
        return all.harness.ask({ op: "mandate", object: "harness/session", pass: passOf(all.harness), ...(agent && { agent }) });
      };
      return { ...all, give, links: () => all.broker.snapshot().links };
    }

    test("which lasts when they do not ask any more, but only for an object of its own", async () => {
      const { harness, user, guest, owner, give: mandate, broker } = await give();
      const forIt = { mandate: "harness/session" };
      expect(await harness.ask({ ...on, ...forIt })).toBe("denied");
      expect(await mandate(user)).toBe("ok");
      const pass = passOf(harness);
      harness.session.receive({ op: "pass.end", pass });
      expect(await harness.ask({ op: "mandate", object: "harness/session", pass })).toBe("denied");
      expect(await harness.ask({ ...on, ...forIt })).toBe("ok");
      expect(owner.log.findLast(({ op }) => op === "set")).toMatchObject({ by: { client: "user" }, through: { client: "harness" } });
      expect(await harness.ask({ ...tiles, ...forIt })).toBe("denied");
      expect(await guest.ask({ ...on, ...forIt })).toBe("denied"); // Nobody else can use it.
      await user.ask(ask);
      expect(await harness.ask({ op: "mandate", object: "owner/lamp", pass: passOf(harness) })).toBe("denied");

      broker.endMandate({ client: "maker" }, "harness/session");
      expect(await harness.ask({ ...on, ...forIt })).toBe("denied");
      await mandate(user);
      harness.session.receive({ op: "remove", object: "harness/session" });
      expect(broker.mandates()).toEqual([]);
    });

    test("and a link follows the one who gave it", async () => {
      const { harness, user, guest, permit: allow, give: mandate, links, broker } = await give();
      const permit = (who: string, given: Partial<Permissions>) => {
        allow(who, given);
        broker.permissionsChanged(who);
      };
      const problem = () => harness.log.findLast(({ op, link }) => op !== "result" && link)?.link.problem?.code;
      await harness.ask({ op: "watch", topic: "links" });
      await mandate(guest);
      expect(await harness.ask(link)).toBe("denied"); // A guest may only use lamps.
      await mandate(user);
      expect(await harness.ask(link)).toBe("ok");
      expect(links()).toMatchObject([{ createdBy: { client: "user" }, through: { client: "harness" }, mandate: "harness/session" }]);
      permit("user", { read: ["*"] });
      expect(problem()).toBe("denied");
      permit("user", { read: ["*"], use: ["*"] });
      expect(problem()).toBeUndefined();

      await mandate(guest);
      expect([problem(), links()[0]!.createdBy.client]).toEqual(["denied", "guest"]);
      await mandate(user);
      expect(problem()).toBeUndefined();
      permit("harness", { share: ["*"], read: ["*"], act: ["Lamp"] });
      expect(problem()).toBe("denied"); // The limit of the harness itself.
      permit("harness", { share: ["*"], read: ["*"], act: ["*"] });

      // Also after a restart.
      const stored = JSON.parse(JSON.stringify(broker.snapshot()));
      expect(new Broker({ stored, gate: broker.gate! }).snapshot()).toMatchObject({ links: links(), mandates: broker.mandates() });
      broker.endMandate({ client: "maker" }, "harness/session");
      expect(problem()).toBe("denied");
      // What it made for somebody can always be taken back.
      expect(await harness.ask({ op: "unlink", link: links()[0]!.id })).toBe("ok");
    });

    test("with which everything inside the object can be used", async () => {
      const { harness, guest, owner, give: mandate } = await give();
      await harness.ask({ op: "share", key: "node", type: "Switchable@1", parent: "harness/session" });
      await harness.ask({ op: "share", key: "other", type: "Switchable@1" });
      await mandate(guest);
      const set = (object: string) => harness.ask({ ...on, object, mandate: "harness/session" });
      expect([await set("harness/node"), await set("harness/other"), await set("owner/switch")]).toEqual(["ok", "denied", "denied"]);
      expect(await harness.ask({ ...link, to: "harness/node#ins.on" })).toBe("ok");
      expect(owner.log.some(({ op }) => op === "set")).toBeFalse();
    });

    test("and an agent can have permissions of its own", async () => {
      const { harness, user, guest, owner, gate, permit, give: mandate, broker } = await give();
      const agents: Record<string, Permissions> = {};
      const permissionsOf = gate.permissionsOf.bind(gate);
      gate.permissionsOf = (identity) => (identity.agent ? (agents[identity.agent] ?? NOTHING) : permissionsOf(identity));
      (gate as Gate).isAgent = (id) => Object.hasOwn(agents, id);
      const asAgent = async (who: Client, message: object) => {
        await who.ask(ask);
        return harness.ask({ ...message, pass: passOf(harness), agent: "owner/agent" });
      };
      expect(await asAgent(user, on)).toBe("ok"); // It has none, so the person counts.
      expect(owner.log.findLast(({ op }) => op === "set").by).toEqual({ client: "user" });

      agents["owner/agent"] = { ...NOTHING, read: ["*"], edit: ["acme.*"] };
      expect(await asAgent(user, on)).toBe("denied");
      expect(await asAgent(guest, tiles)).toBe("ok"); // It may do more than a guest.
      expect(owner.log.findLast(({ op }) => op === "set").by).toEqual({ client: "guest", agent: "owner/agent" });
      expect(await guest.ask({ ...tiles, agent: "owner/agent" })).toBe("denied"); // Only with somebody's pass.
      permit("harness", { share: ["*"], read: ["*"], act: ["Lamp"] });
      expect(await asAgent(guest, tiles)).toBe("denied");
      permit("harness", { share: ["*"], read: ["*"], act: ["*"] });

      // When that ends, what it has made does not get the permissions of the person instead.
      await mandate(user, "owner/agent");
      expect(broker.mandates()[0]!.by).toEqual({ client: "user", agent: "owner/agent" });
      delete agents["owner/agent"];
      broker.permissionsChanged("owner/agent");
      expect(await harness.ask({ ...on, mandate: "harness/session" })).toBe("denied");
      expect(await asAgent(user, on)).toBe("ok");
    });
  });

  test("and others get no pass", async () => {
    const { user, owner } = await setUpHarness();
    await user.ask({ op: "call", object: "owner/lamp", call: "identify" });
    expect(owner.log.findLast(({ op }) => op === "call").pass).toBeUndefined();
  });
});

test("permissions that were stored without one that is new do not give it", () => {
  const { edit, act, ...old } = { ...NOTHING, read: ["*"], use: ["Lamp"] };
  expect(completePermissions(old)).toEqual({ ...NOTHING, read: ["*"], use: ["Lamp"] });
});
