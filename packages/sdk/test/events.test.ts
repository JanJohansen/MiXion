// Events that set an input, and the call `toggle` (DESIGN 9).

import { afterEach, expect, test } from "bun:test";
import { cleanUp, connect, createBroker, errorCode, settle, until } from "./helpers";

afterEach(cleanUp);

async function setUp() {
  const broker = createBroker({ removeAfterMs: 5 });
  const buttons = connect(broker, "buttons");
  const type = await buttons.defineType({
    name: "acme.Dial",
    version: 1,
    outs: { level: "number" },
    events: { pressed: {}, turned: { data: { to: "number" } } },
  });
  const a = await buttons.share(type, { key: "a" });
  const b = await buttons.share(type, { key: "b" });
  const owner = connect(broker, "owner");
  const lamp = await owner.share("Lamp@1", { key: "lamp" });
  const told: unknown[] = [];
  lamp.ins.brightness.onChange((value, { source, by }) => told.push([value, source ?? by.client]));
  lamp.ins.on.onChange((on) => lamp.outs.on.set(on));
  const user = connect(broker, "user");
  const links: any[] = [];
  user.links.watch((link) => links.push(link));
  const latest = (id: string) => links.findLast((link) => link.id === id);
  return { broker, buttons, a, b, owner, lamp, told, user, latest };
}

test("any number of events can set an input, also one that follows a value", async () => {
  const { a, b, lamp, told, user, latest } = await setUp();
  const follow = await user.link(a.outs.level, lamp.ins.brightness);
  const first = await user.link(a.events.turned, lamp.ins.brightness);
  await user.link(b.events.turned, lamp.ins.brightness);
  expect(await errorCode(user.link(b.outs.level, lamp.ins.brightness))).toBe("port_linked");
  expect(await errorCode(user.link(b.events.pressed, lamp.ins.brightness))).toBe("link_mismatch");

  a.outs.level.set(10);
  await until(() => told.length === 1);
  b.events.turned.emit({ to: 20 });
  await until(() => told.length === 2);
  expect(latest(follow.id).overridden).toBe(true);
  a.events.turned.emit({ to: 30 });
  a.outs.level.set(40);
  await until(() => told.length === 4);
  await settle();
  expect(latest(follow.id).overridden).toBe(false);
  expect(told).toEqual([
    [10, "buttons/a#outs.level"],
    [20, "buttons/b#events.turned"],
    [30, "buttons/a#events.turned"],
    [40, "buttons/a#outs.level"],
  ]);

  // A value that does not fit is a problem of that link only.
  a.events.turned.emit({ to: 400 });
  await until(() => latest(first.id).problem);
  expect(latest(first.id).problem.message).toContain("at most 100");
  expect(latest(follow.id)).toMatchObject({ overridden: false, problem: null });
  expect(lamp.ins.brightness.value).toBe(40);
});

test("the source of an event going away does not make the input stale", async () => {
  const { buttons, b, lamp, user } = await setUp();
  const link = await user.link(b.events.turned, lamp.ins.brightness);
  b.events.turned.emit({ to: 20 });
  await until(() => lamp.ins.brightness.value === 20);
  buttons.close();
  await settle();
  expect(lamp.ins.brightness.stale).toBe(false);
  await link.remove();
  expect(lamp.ins.brightness.value).toBe(20);
});

test("an exclusive link must be the only one", async () => {
  const { a, b, lamp, user } = await setUp();
  const event = await user.link(b.events.turned, lamp.ins.brightness);
  expect(await errorCode(user.link(a.outs.level, lamp.ins.brightness, { exclusive: true }))).toBe("port_linked");
  await event.remove();
  await user.link(a.outs.level, lamp.ins.brightness, { exclusive: true });
  expect(await errorCode(user.link(b.events.turned, lamp.ins.brightness))).toBe("port_linked");
});

test("two buttons toggle one lamp, and none of the presses are lost", async () => {
  const { a, b, lamp, user } = await setUp();
  await user.link(a.events.pressed, lamp.calls.toggle);
  await user.link(b.events.pressed, lamp.calls.toggle);
  const seen: unknown[] = [];
  user.object(lamp.id).port("outs.on").subscribe((on) => seen.push(on));
  a.events.pressed.emit();
  b.events.pressed.emit();
  a.events.pressed.emit();
  await until(() => seen.length === 4);
  expect(seen).toEqual([null, true, false, true]);
  lamp.calls.toggle.handle(() => lamp.outs.on.set(null)); // A program can do it in its own way.
  await user.object(lamp.id, "Lamp@1").calls.toggle();
  await until(() => seen.at(-1) === null);
});
