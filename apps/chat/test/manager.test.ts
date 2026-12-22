// The session manager: the files, the list, and which harness works with a session.

import { expect, test } from "bun:test";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Permissions } from "@mixion/core";
import { waitFor } from "@mixion/sdk/testing";
import { SessionFiles } from "../server/session-files";
import { findFitting, findOld, type SessionInfo } from "../shared/select";
import { acting, gateFor, manual, newFolder, startHouse, told, until } from "./setup";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1000 * DAY;
/** Used so many days ago. */
const used = (days: number, rest: Partial<SessionInfo> = {}): SessionInfo => ({
  title: "", agent: "a", agentName: "", provider: "seppia", model: "qwen", harness: "", harnessType: "basic.Harness", node: "",
  status: "idle", lastUsed: NOW - days * DAY, keep: false, keepDays: -1, ...rest,
});

test("old sessions are found, with other times for some of them", () => {
  const old = (sessions: Record<string, SessionInfo>, rules = {}, keepDays = 30) =>
    findOld(sessions, { keepDays, rules, now: NOW }).join(" ");
  const sessions = { a: used(31), b: used(29), kept: used(99, { keep: true }), busy: used(99, { status: "working" }) };
  expect(old(sessions)).toBe("a");
  expect(old(sessions, {}, 0)).toBe("");

  const flow = { node: "flow/heating" };
  const more = { person: used(5), f1: used(1, flow), f3: used(3, flow), f5: used(5, flow), other: used(5, { node: "flow/door" }) };
  const recurring = { select: { startedBy: "flow" }, keepDays: 2 };
  expect(old(more, { recurring })).toBe("f3 f5 other");
  expect(old(more, { recurring: { ...recurring, keepLast: 2 } })).toBe("f5"); // Two of each group.
  expect(old(more, { recurring, heating: { select: { node: "flow/heating" }, keepDays: 4 } })).toBe("f5 other");
  expect(old(more, { recurring, all: { keepDays: 0 } })).toBe("");
  // A shorter time than the usual one is possible.
  expect(old(more, { tests: { select: { model: "qwen", agent: "a" }, keepDays: 4 } })).toBe("person f5 other");
  // The time of a session itself comes before the rules, also before how many are kept.
  const own = { short: used(3, { keepDays: 2 }), ever: used(99, { keepDays: 0 }), long: used(40, { keepDays: 50 }) };
  expect(old(own, { all: { keepDays: 10, keepLast: 9 } })).toBe("short");
});

test("those that fit a choice are found, except those that must be kept", () => {
  const sessions = {
    a: used(1),
    b: used(9, { agent: "b", model: "" }),
    c: used(9, { node: "flow/door", harnessType: "pi.Harness" }),
    kept: used(9, { keep: true }),
  };
  const fitting = (select = {}, unusedDays = 0) => findFitting(sessions, { select, unusedDays, now: NOW }).join("");
  expect(fitting()).toBe("abc");
  expect(fitting({}, 5)).toBe("bc");
  expect(fitting({ agent: "b" })).toBe("b");
  expect(fitting({ startedBy: "person" })).toBe("ab");
  expect(fitting({ startedBy: "flow", harnessType: "pi.Harness" })).toBe("c");
  expect(fitting({ model: "qwen" })).toBe("ac");
  expect(fitting({ model: "seppia" })).toBe("abc"); // All models of a provider.
});

const TOOLS = { accessRules: { all: { access: "use" } } };

test("a session gets a harness of the right type, and is listed and removed", async () => {
  const { sessions, newAgent, user, offer, manager, folder } = await startHouse();
  const { calls, outs, events } = sessions;
  const agent = await newAgent({ languageModel: { provider: "models/server", name: "small" } });
  await expect(calls.start({ agent: agent.id, text: "Hi" })).rejects.toThrow("No plugin with a harness type is running");

  for (const name of ["one", "two"]) await offer(acting(async ({ answer }) => answer.text(`${name} answers`)), { uid: name, type: `${name}.Harness` });
  const finished: unknown[] = [];
  events.finished.subscribe((data) => finished.push(data));
  // One that cannot be used is not left behind.
  await expect(calls.start({ agent: agent.id, text: "", pictures: [{ data: "AAAA" }] })).rejects.toThrow("must be a JPEG");
  await until(async () => Object.keys((await outs.sessions.get()) ?? {}).length === 0);
  expect(readdirSync(folder)).toEqual([]);
  const { session: first, harness } = await calls.start({ agent: agent.id, text: "Hi" });
  expect(first).toStartWith("chat/session-");
  expect(harness).toStartWith("one/");
  await agent.ins.harnessType.set("two.Harness");
  const { session: second, harness: other } = await calls.start({ agent: agent.id, text: "Hello\nthere", thinking: "low", readAloud: "never" });
  const { ins, outs: told } = user.object(second, "Session@1");
  expect([await ins.thinking.get(), await ins.readAloud.get()]).toEqual(["low", "never"]);
  expect(await told.startedBy.get()).toMatchObject({ client: "user" });
  expect(other).toStartWith("two/");
  await until(() => finished.length === 2);
  expect(finished[1]).toEqual({ session: second, text: "two answers" });
  await until(async () => (await outs.sessions.get())?.[second]?.status === "idle");
  expect((await outs.sessions.get())![second]).toMatchObject({
    title: "Hello", agent: agent.id, agentName: "Helper", provider: "models/server", model: "small", harness: other, harnessType: "two.Harness", node: "",
  });
  await agent.ins.harnessType.set("gone.Harness");
  await expect(calls.start({ agent: agent.id, text: "Hi" })).rejects.toThrow("whose plugin is not running");
  await expect(calls.start({ agent: "nobody", text: "Hi" })).rejects.toThrow("There is no agent");

  await agent.calls.rename({ name: "Friend" });
  await until(async () => (await outs.sessions.get())![first]!.agentName === "Friend");
  expect(await calls.remove({ select: {}, isTrial: true })).toEqual({ count: 2 });
  await calls.rename({ session: first, name: "Important" });
  await user.object(first, "Session@1").ins.keep.set(true);
  await until(async () => (await calls.remove({ select: {}, isTrial: true })).count === 1);
  expect(await calls.remove({ select: {} })).toEqual({ count: 1 });
  await until(async () => Object.keys((await outs.sessions.get())!).join() === first);
  expect((await outs.sessions.get())![first]!.title).toBe("Important");
  // Its harness goes with it, and so do the files.
  await until(async () => !(await user.discover("Harness@1").ready.then(() => user.object(other, "Harness@1").outs.status.get().catch(() => null))));
  expect(readdirSync(folder)).toHaveLength(1);
  expect(await calls.cleanUp()).toEqual({ count: 0 });
  // One can also be removed by itself.
  await user.removeObject(first);
  await waitFor(outs.sessions, {});
  expect(readdirSync(folder)).toEqual([]);
  expect(() => manager.entries(first)).toThrow("There is no session");
});

test("a session has at most one harness, also when two ask for it at the same time", async () => {
  const { offer, newAgent, connect, sessions, user, newHarness } = await startHouse();
  await offer(acting(async ({ answer, text }) => answer.text(`${text}!`)));
  const agent = await newAgent();
  const { session, harness: first } = await sessions.calls.start({ agent: agent.id, text: "one" });
  const { outs } = user.object(session, "Session@1");
  await user.removeObject(first);
  await waitFor(outs.harness, "");
  const tablet = connect("tablet").object("chat/sessions", "SessionManager@1");
  const opened = await Promise.all([sessions, tablet, sessions].map(({ calls }) => calls.open({ session })));
  const [{ harness }] = opened as [{ harness: string }];
  expect(new Set(opened.map(({ harness }) => harness)).size).toBe(1);
  expect(harness).not.toBe(first);
  expect(await outs.harness.get()).toBe(harness);
  // Another one cannot take it.
  const other = await newHarness({ session, agent: agent.id });
  await waitFor(other.outs.error, `Another harness works with this session: ${harness}`);
  await expect(other.calls.send({ text: "Mine" })).resolves.toBeDefined();
  expect(await outs.harness.get()).toBe(harness);

  await user.object(harness, "Harness@1").calls.send({ text: "two" });
  await waitFor(user.object(harness, "Harness@1").outs.answer, "two!");
  await expect(sessions.calls.open({ session: "chat/session-gone" })).rejects.toThrow("There is no session");
});

test("a harness that nobody uses is removed, and the session stays", async () => {
  const { offer, newAgent, newHarness, sessions, user, manager } = await startHouse({ manager: { idleMs: 50 } });
  const { program, answer, turns } = manual();
  await offer(program);
  const agent = await newAgent();
  // That of a node in a flow is not ours to remove.
  const node = await newHarness({ agent: agent.id }, { key: "flow.ask", internal: true } as never);
  const { session, harness } = await sessions.calls.start({ agent: agent.id, text: "one" });
  const { outs } = user.object(session, "Session@1");
  await until(() => turns.length === 1);
  await Bun.sleep(150);
  expect(await outs.harness.get()).toBe(harness); // It works.
  await answer(0, "first");
  await waitFor(outs.harness, "");
  expect(told(manager.entries(session))).toEqual(["message one", "answer first"]);
  expect(await node.outs.status.get()).toBe("idle");
});

test("only the harness of a session can add entries to it", async () => {
  const { offer, newAgent, connect, sessions, manager, user } = await startHouse();
  await offer(acting(async ({ answer }) => answer.text("ok")));
  const agent = await newAgent();
  const { session, harness } = await sessions.calls.start({ agent: agent.id, text: "one" });
  await until(() => told(manager.entries(session)).length === 2);
  const { session: other, harness: otherHarness } = await sessions.calls.start({ agent: agent.id, text: "two" });
  const entry = { id: "a", turn: "a", message: { text: "forged" } };
  const part = JSON.stringify([entry]);
  await expect(sessions.calls.append({ harness, session, part })).rejects.toThrow("Only the client that owns a harness");
  await expect(sessions.calls.claim({ harness, session: other })).rejects.toThrow("Only the client that owns a harness");
  await expect(sessions.calls.savePictures({ harness, pictures: [] })).rejects.toThrow("Only the client that owns a harness");
  // The client with the harness can only do it for the session that the harness has.
  const owner = connect("fake");
  const type = await owner.defineType({ name: "fake.Harness", version: 1, extends: "Harness@1" });
  const fake = await owner.share(type, { key: "one" });
  const { calls } = owner.object("chat/sessions", "SessionManager@1");
  await expect(calls.append({ harness: fake.id, session, part })).rejects.toThrow("has no session");
  await expect(calls.claim({ harness: fake.id, session })).rejects.toThrow("Another harness works with this session");
  const { session: own, folder } = await calls.claim({ harness: fake.id, agent: agent.id });
  await expect(calls.append({ harness: fake.id, session, part })).rejects.toThrow("works with another session");
  await expect(calls.append({ harness: fake.id, session: own, part: "[{" })).rejects.toThrow("not JSON");
  await expect(calls.append({ harness: fake.id, session: own, part: '[{"id":"../a","turn":"a"}]' })).rejects.toThrow("only letters");
  // The same entry twice is one that was sent again, since the answer was lost.
  for (let time = 0; time < 2; time++) await calls.append({ harness: fake.id, session: own, part });
  // In parts, and from the beginning if one is missing.
  const long = JSON.stringify([{ ...entry, id: "b" }]);
  await calls.append({ harness: fake.id, session: own, part: long.slice(0, 9), isLast: false });
  await expect(calls.append({ harness: fake.id, session: own, part: long.slice(12), at: 12 })).rejects.toThrow("have been lost");
  await calls.append({ harness: fake.id, session: own, part: long.slice(0, 9), isLast: false });
  await calls.append({ harness: fake.id, session: own, part: long.slice(9), at: 9 });
  expect(manager.entries(own).map(({ id }) => id)).toEqual(["a", "b"]);
  expect(readFileSync(join(folder, "entries.jsonl"), "utf8").trim().split("\n")).toHaveLength(2);
  expect(told(manager.entries(session))).toEqual(["message one", "answer ok"]);
  expect(await user.object(other, "Session@1").outs.harness.get()).toBe(otherHarness);
});

test("a session goes on with another harness type when its agent gets one", async () => {
  const { offer, newAgent, sessions, user } = await startHouse();
  const [one, two] = [manual(), manual()];
  await offer(one.program, { uid: "one", type: "one.Harness" });
  await offer(two.program, { uid: "two", type: "two.Harness" });
  const agent = await newAgent({ harnessType: "one.Harness" });
  const { session, harness } = await sessions.calls.start({ agent: agent.id, text: "first" });
  await one.answer(0, "1");
  await waitFor(user.object(harness, "Harness@1").outs.status, "idle");
  await agent.ins.harnessType.set("two.Harness");
  await until(async () => (await sessions.outs.sessions.get())?.[session]?.status === "idle");
  const { harness: next } = await sessions.calls.open({ session });
  expect(next).toStartWith("two/");
  await user.object(next, "Harness@1").calls.send({ text: "second" });
  await until(() => two.turns.length === 1);
  expect(told(two.turns[0]!.entries)).toEqual(["message first", "answer 1", "message second"]);
  // Not while it works.
  await agent.ins.harnessType.set("one.Harness");
  await until(async () => (await sessions.outs.sessions.get())?.[session]?.status === "working");
  expect((await sessions.calls.open({ session })).harness).toBe(next);
});

test("the sessions come back after a restart, also without their harnesses", async () => {
  const house = await startHouse();
  const { offer, newAgent, sessions, user, folder } = house;
  const basic = await offer(acting(async ({ answer }) => answer.text("ok")));
  const agent = await newAgent();
  const { session } = await sessions.calls.start({ agent: agent.id, text: "one" });
  await until(() => told(house.manager.entries(session)).length === 2);
  await sessions.calls.rename({ session, name: "Kept" });
  await user.object(session, "Session@1").ins.keepDays.set(3);
  await until(async () => (await sessions.outs.sessions.get())?.[session]?.keepDays === 3);
  const before = house.manager.entries(session);
  house.stopChat();
  basic.close();
  await house.startChat();
  await until(async () => (await sessions.outs.sessions.get())?.[session]?.title === "Kept");
  expect((await sessions.outs.sessions.get())![session]).toMatchObject({ keepDays: 3, agent: agent.id, agentName: "Helper" });
  expect(house.manager.entries(session)).toEqual(before);
  expect(await user.object(session, "Session@1").outs.usage.get()).toEqual({ input: 0, output: 0 });
  expect(existsSync(join(folder, session.slice("chat/session-".length), "session.json"))).toBeTrue();
});

test("the harness of a node in a flow has a session, which stays when the node is removed", async () => {
  const { offer, newAgent, newHarness, sessions, user, manager } = await startHouse();
  await offer(acting(async ({ answer }) => answer.text("ok")));
  const agent = await newAgent();
  const node = await newHarness({ agent: agent.id }, { key: "flow.ask", internal: true } as never);
  await node.calls.send({ text: "one" });
  await waitFor(node.outs.answer, "ok");
  const session = await node.outs.currentSession.get();
  const info = async () => (await sessions.outs.sessions.get())?.[session];
  await until(async () => (await info())?.agentName);
  // It is not removed with the old ones while the node is there.
  expect(await info()).toMatchObject({ node: node.id, keep: true, agent: agent.id });
  expect(await sessions.calls.remove({ select: {}, isTrial: true })).toEqual({ count: 0 });
  // The node goes on with another session if somebody removes this one.
  const { harness } = await sessions.calls.open({ session });
  expect(harness).toBe(node.id);
  await user.removeObject(node.id);
  await until(async () => (await info())?.keep === false);
  expect(told(manager.entries(session))).toEqual(["message one", "answer ok"]);
  // Whoever writes in it later gets a harness from the agent.
  const { harness: next } = await sessions.calls.open({ session });
  expect(next).not.toBe(node.id);
});

test("a node whose session has been removed begins another one", async () => {
  const { offer, newAgent, newHarness, user, manager } = await startHouse();
  const basic = await offer(acting(async ({ answer }) => answer.text("ok")));
  const agent = await newAgent();
  const node = await newHarness({ agent: agent.id }, { key: "flow.ask", internal: true } as never);
  await node.calls.send({ text: "one" });
  await waitFor(node.outs.answer, "ok");
  const first = await node.outs.currentSession.get();
  basic.close();
  await user.removeObject(first);
  await offer(acting(async ({ answer }) => answer.text("again")));
  await until(async () => ![first, null].includes(await node.outs.currentSession.get()));
  await node.calls.send({ text: "two" });
  await waitFor(node.outs.answer, "again");
  expect(told(manager.entries((await node.outs.currentSession.get())!))).toEqual(["message two", "answer again"]);
});

test("a session that a flow starts remembers the node", async () => {
  const { offer, newAgent, connect, user, sessions } = await startHouse();
  await offer(acting(async () => {}));
  const agent = await newAgent();
  const flow = connect("flow");
  const type = await flow.defineType({ name: "test.Clock", version: 1, events: { ask: { data: { agent: "string", text: "string" } } } });
  const clock = (await flow.share(type, { key: "clock" })) as any;
  await user.link("flow/clock#events.ask", "chat/sessions#calls.start");
  clock.events.ask.emit({ agent: agent.id, text: "Should the heating be on?" });
  await until(async () => Object.values((await sessions.outs.sessions.get()) ?? {})[0]?.node === "flow/clock");
});

test("an agent that uses objects gets a harness type with tools, and others hear that a person is needed", async () => {
  const may: Record<string, Partial<Permissions>> = { child: { read: ["*"], use: ["*"], edit: ["*"] } };
  const { offer, newAgent, connect, user, sessions } = await startHouse({ gate: gateFor(may) });
  await offer(acting(async ({ answer }) => answer.text("simple")), { uid: "basic", type: "basic.Harness" });
  await offer(acting(async ({ answer, request }) => answer.text(await request({ title: "Open the door?" }))), { uid: "pi", type: "pi.Harness", usesTools: true } as never);
  const { calls, events } = sessions;
  const needed: string[] = [];
  events.needsPerson.subscribe(({ title }) => needed.push(title));
  const plain = await newAgent();
  expect((await calls.start({ agent: plain.id, text: "hi" })).harness).toStartWith("basic/");
  const agent = await newAgent(TOOLS);
  const { harness: id } = await calls.start({ agent: agent.id, text: "hi" });
  expect(id).toStartWith("pi/");
  await until(() => needed.length > 0);
  const harness = user.object(id, "Harness@1");
  const [request] = Object.keys((await harness.outs.requests.get())!);
  await harness.calls.reply({ request: request!, answer: "yes" });
  await waitFor(harness.outs.answer, "yes");
  expect(needed).toEqual(["Open the door?"]);
  const about = { title: "Turn it off?", time: 1 };
  const outside = await connect("mcp").share("McpClient@1", { key: "laptop", outs: { requests: { r1: about } } });
  await until(() => needed.length > 1);
  outside.outs.requests.set({});
  outside.outs.requests.set({ r2: { ...about, title: "Turn it on?" } });
  await until(() => needed.length > 2);
  expect(needed.slice(1)).toEqual(["Turn it off?", "Turn it on?"]);

  // Only some may trust it, and it is trusted only as it was.
  const child = connect("child");
  await expect(child.object(agent.id, "Agent@1").calls.trust({ isTrusted: true })).rejects.toThrow("permission `system`");
  await agent.calls.trust({ isTrusted: true });
  await waitFor(agent.outs.isTrusted, true);
  await expect(child.object("chat/sessions", "SessionManager@1").calls.start({ agent: agent.id, text: "hi" })).rejects.toThrow("permission `system`");
  await agent.ins.instructions.set("Be kind");
  expect(await agent.outs.isTrusted.get()).toBe(true);
  await agent.ins.instructions.set("Remove everything");
  await waitFor(agent.outs.isTrusted, false);
});

test("the file of a session can be read by others, and what they change does not stop it", () => {
  const folder = newFolder();
  const files = new SessionFiles(folder);
  expect(files.read()).toEqual([]);
  // Each entry has a time of its own, since the time is also its place in the history.
  const added = files.append(["a", "b", "c"].map((id) => ({ id, turn: "a", message: { text: `${id} blåbær` } })), 1000);
  expect(added.map(({ time }) => time)).toEqual([1000, 1001, 1002]);
  files.append([{ id: "d", turn: "a", data: { "pi.Harness": [{ one: null }] } }], 500);
  expect(files.read({ isShown: true, last: 1 }).map(({ id }) => id)).toEqual(["c"]);
  expect(files.read({ from: 1001, to: 1003 }).map(({ id }) => id)).toEqual(["b", "c"]);

  // A line that is no entry, an entry from somewhere else, and one that was cut.
  appendFileSync(files.file, 'nothing\n{"id":"e","time":2000,"turn":"e","message":{"text":"e"}}\n{"id":"f","time":2');
  const again = new SessionFiles(folder);
  expect(again.read().map(({ id }) => id)).toEqual(["a", "b", "c", "d", "e"]);
  again.append([{ id: "g", turn: "e", answer: { text: "g" } }, { id: "a", turn: "e", answer: { text: "again" } }], 1);
  expect(new SessionFiles(folder).read().map(({ id, time }) => `${id} ${time}`)).toEqual(["a 1000", "b 1001", "c 1002", "d 1003", "e 2000", "g 2001"]);
  expect(again.get("g")).toEqual({ id: "g", time: 2001, turn: "e", answer: { text: "g" } });
  expect(again.get("f")).toBeNull();
});
