// Persistent objects (DESIGN 7.3).

import { afterEach, expect, test } from "bun:test";
import type { Broker, Definition } from "@mixion/core";
import { cleanUp, connect, createBroker, errorCode, settle, type TestHub, until, warnings } from "./helpers";

afterEach(cleanUp);

const NOTE = {
  name: "acme.Note",
  version: 1,
  ins: { text: { type: "string", default: "" }, cursor: { type: "number", persist: false }, feed: "audio" },
  outs: { words: "number", busy: { type: "boolean", persist: false } },
  events: { saved: {} },
} as const;

/** What a hub has after a restart, if it was saved just before. */
function restart(broker: Broker): Broker {
  const stored = broker.snapshot();
  const values = Object.fromEntries(stored.objects.flatMap(({ id }) => [[id, broker.storedValues(id)!]]));
  broker.close();
  return createBroker(JSON.parse(JSON.stringify({ stored: { ...stored, values } })));
}

test("an object gets its values back when its owner returns", async () => {
  const broker = createBroker({ removeAfterMs: 5 });
  const first = connect(broker, "owner");
  const type = await first.defineType(NOTE);
  const note = await first.share(type, { key: "note", persist: true, ins: { text: "start" } });
  expect(note.ins.text.value).toBe("start");
  const user = connect(broker, "user");
  await user.object("owner/note").port("ins.text").set("two words");
  await user.object("owner/note").port("ins.cursor").set(4);
  note.outs.words.set(2);
  note.outs.busy.set(true);
  await settle();
  expect(broker.storedValues("owner/note")).toEqual({ "ins.text": "two words", "outs.words": 2 });

  first.close();
  await Bun.sleep(20);
  const found = user.discover("acme.Note");
  await found.ready;
  expect(found.objects.map(({ descriptor: { online, persist } }) => ({ online, persist }))).toEqual([
    { online: false, persist: true },
  ]);

  const again = await connect(broker, "owner").share(type, { key: "note", persist: true, ins: { text: "start" } });
  expect(again.ins.text).toMatchObject({ value: "two words", stale: false });
  expect(again.ins.cursor.value).toBeNull();
  expect(again.outs.busy).toMatchObject({ value: null, stale: false });
  // It was true then, but nobody knows about now.
  expect(again.outs.words).toMatchObject({ value: 2, stale: true });
  const seen: unknown[] = [];
  user.object("owner/note").port("outs.words").subscribe((value, { stale }) => seen.push([value, stale]));
  await until(() => seen.length === 1);
  again.outs.words.set(2);
  await until(() => seen.length === 2);
  expect(seen).toEqual([[2, true], [2, false]]);
});

/** Offers notes, and keeps those that it has made. */
async function offerNotes(hub: TestHub) {
  const made: { id: string; text: unknown; by: string }[] = [];
  const removed: string[] = [];
  const type = await hub.defineType(NOTE);
  await hub.offer(type, { persist: true }, (note, { by }) => {
    made.push({ id: note.id, text: note.ins.text.value, by: by.client });
    return () => removed.push(note.id);
  });
  return { made, removed };
}

test("objects from an offer are made again, also after the hub has restarted", async () => {
  let broker = createBroker();
  let owner = connect(broker, "owner");
  await offerNotes(owner);
  let user = connect(broker, "user");
  const options = { key: "a", name: "List", description: "What to buy", labels: { room: "hall" }, parent: "owner/b", internal: true };
  await user.create("acme.Note@1", { ...options, ins: { text: "milk" } });
  await user.create("acme.Note@1", { key: "b" });
  await user.object("owner/a").port("ins.text").set("milk, bread");
  await settle();

  broker = restart(broker);
  user = connect(broker, "user");
  owner = connect(broker, "owner");
  const { made, removed } = await offerNotes(owner);
  // They are all there when the offer has been answered.
  expect(made.sort((a, b) => a.id.localeCompare(b.id))).toEqual([
    { id: "owner/a", text: "milk, bread", by: "user" },
    { id: "owner/b", text: "", by: "user" },
  ]);
  const found = user.discover("acme.Note", { internal: true });
  await found.ready;
  const { descriptor } = found.objects.find(({ id }) => id === "owner/a")!;
  const { key: _, ...expected } = options;
  expect(descriptor).toMatchObject({ ...expected, online: true, created: true, persist: true });

  // What is removed does not come back.
  await user.removeObject("owner/a");
  expect(removed).toEqual(["owner/a"]);
  expect(broker.storedValues("owner/a")).toBeUndefined();
  broker = restart(broker);
  expect((await offerNotes(connect(broker, "owner"))).made.map(({ id }) => id)).toEqual(["owner/b"]);
});

test("a lost connection does not make the objects twice", async () => {
  const broker = createBroker();
  const owner = connect(broker, "owner");
  const { made } = await offerNotes(owner);
  await connect(broker, "user").create("acme.Note@1", { key: "a", ins: { text: "x" } });
  owner.disconnect();
  await until(() => owner.status !== "online");
  await until(() => owner.status === "online");
  await settle();
  expect(made).toHaveLength(1);
  expect(broker.snapshot().objects).toMatchObject([{ id: "owner/a" }]);
});

test("somebody can also ask for one persistent object, or remove it while it is offline", async () => {
  const broker = createBroker({ removeAfterMs: 5 });
  const owner = connect(broker, "owner");
  const type = await owner.defineType(NOTE);
  await owner.offer(type, {}, () => {});
  const user = connect(broker, "user");
  await user.create(type, { key: "kept", persist: true });
  await user.create(type, { key: "other" });
  owner.close();
  await Bun.sleep(20);
  expect(broker.snapshot().objects.map(({ id }) => id)).toEqual(["owner/kept"]);

  const again = connect(broker, "owner");
  await again.defineType(NOTE);
  await user.removeObject("owner/kept");
  expect(broker.snapshot().objects).toEqual([]);
  await again.offer(type, {}, () => {
    throw new Error("It should not be made");
  });
});

test("what cannot be saved or used again is reported", async () => {
  const broker = createBroker();
  const owner = connect(broker, "owner");
  const type = await owner.defineType(NOTE);
  expect(await errorCode(owner.share(type, { persist: true }))).toBe("invalid_value");
  const note = await owner.share(type, { key: "note", persist: true });
  note.outs.words.set(7);
  await settle();
  owner.close();

  // The same object with another type, where the output has become a text.
  const next = connect(broker, "owner");
  const ports = { outs: { words: "string" } } as const;
  const changed = await next.defineType({ name: "acme.Note", version: 2, ...ports });
  const again = await next.share(changed, { key: "note", persist: true });
  expect(again.outs.words.value).toBeNull();
  expect(warnings.splice(0).join()).toContain("A saved value is not used");
  await settle();
  expect(broker.storedValues("owner/note")).toEqual({ "outs.words": null });

  // It does not have to stay persistent.
  next.close();
  const last = connect(broker, "owner");
  await last.share(await last.defineType({ name: "acme.Note", version: 2, ...ports }), { key: "note" });
  expect(broker.storedValues("owner/note")).toBeUndefined();
  expect(broker.snapshot().objects).toEqual([]);
});

test("standard types are not stored, since a later version of the hub may describe them better", async () => {
  const broker = createBroker();
  const lamp = await connect(broker, "owner").share("Lamp@1", { key: "lamp", persist: true });
  const stored = broker.snapshot();
  broker.close();
  expect(stored.types).toEqual([]);

  // Older files have them.
  const older = { name: "Lamp", version: 1, description: "As it was then" } as unknown as Definition;
  const again = createBroker({ stored: { ...stored, types: [older] } });
  expect(warnings).toEqual([]);
  expect(again.snapshot().objects).toMatchObject([{ id: lamp.id, type: "Lamp@1" }]);
  expect(again.types.definition("Lamp@1")!.description).not.toBe("As it was then");
});

test("the texts of a stored type are only used until its client has registered it again", async () => {
  const first = createBroker();
  const owner = connect(first, "owner");
  await owner.share(await owner.defineType({ ...NOTE, description: "Note" }), { key: "note", persist: true });
  const broker = restart(first);
  const text = () => broker.types.get("acme.Note@1")!.description;
  expect(text()).toBe("Note");
  await connect(broker, "owner").defineType({ ...NOTE, description: "A note that somebody has written" });
  expect(text()).toBe("A note that somebody has written");
  expect(broker.snapshot().types).toMatchObject([{ description: "A note that somebody has written" }]);
});
