import { afterEach, expect, test } from "bun:test";
import { offerSessions, type Question } from "@mixion/agent";
import { Broker, EVERYTHING, type Gate, NOTHING, type Permissions, type Session } from "@mixion/core";
import { createHub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { offerAgents } from "../server/agents";
import { startManager } from "../server/manager";
import { findFitting, findOld, type SessionInfo } from "../shared/select";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1000 * DAY;
/** Used so many days ago. */
const used = (days: number, rest: Partial<SessionInfo> = {}): SessionInfo => ({
  title: "", agent: "a", agentName: "", provider: "seppia", model: "qwen", harness: "basic", node: "",
  state: "idle", lastUsed: NOW - days * DAY, keep: false, ...rest,
});

test("old conversations are found, with other times for some of them", () => {
  const old = (sessions: Record<string, SessionInfo>, rules = {}, keepDays = 30) =>
    findOld(sessions, { keepDays, rules, now: NOW }).join(" ");
  const sessions = { a: used(31), b: used(29), kept: used(99, { keep: true }), busy: used(99, { state: "working" }) };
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
});

test("those that fit a choice are found, except those that must be kept", () => {
  const sessions = {
    a: used(1),
    b: used(9, { agent: "b", model: "" }),
    c: used(9, { node: "flow/door", harness: "pi" }),
    kept: used(9, { keep: true }),
  };
  const fitting = (select = {}, unusedDays = 0) => findFitting(sessions, { select, unusedDays, now: NOW }).join("");
  expect(fitting()).toBe("abc");
  expect(fitting({}, 5)).toBe("bc");
  expect(fitting({ agent: "b" })).toBe("b");
  expect(fitting({ startedBy: "person" })).toBe("ab");
  expect(fitting({ startedBy: "flow", harness: "pi" })).toBe("c");
  expect(fitting({ model: "qwen" })).toBe("ac");
  expect(fitting({ model: "seppia" })).toBe("abc"); // All models of a provider.
});

const closing: (() => void)[] = [];
afterEach(() => {
  for (const close of closing.splice(0).reverse()) close();
});

async function until(condition: () => unknown | Promise<unknown>): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (await condition()) return;
    await Bun.sleep(10);
  }
  throw new Error(`Did not happen in time: ${condition}`);
}

test("conversations are started in the right harness, listed and removed", async () => {
  const broker = new Broker({ onWarning: () => {} });
  const connect = (uid: string) => {
    const hub = createHub({ broker, uid, onWarning: () => {} });
    closing.push(() => hub.close());
    return hub;
  };
  const chat = connect("chat");
  await offerAgents(chat);
  const manager = await startManager(chat);
  closing.push(() => manager.stop());
  const provider = await connect("models").share("ModelProvider@1", {
    key: "server",
    outs: { url: "http://models", models: { small: { name: "Small" } } },
  });
  provider.calls.prepare.handle(() => ({ isReady: true }));
  const user = connect("user");
  const { calls, outs, events } = user.object("chat/sessions", "SessionManager@1");
  const model = { provider: "models/server", name: "small" };
  const agent = await user.create("Agent@1", { key: "helper", name: "Helper", ins: { languageModel: model } });
  await expect(calls.start({ agent: agent.id, text: "Hi" })).rejects.toThrow("No harness is running");

  for (const name of ["one", "two"]) {
    const program = { open: () => ({ ask: async ({ answer }: any) => answer.text(`${name} answers`) }) };
    await offerSessions(connect(name), { name, type: `${name}.Session`, program });
  }
  const finished: unknown[] = [];
  events.finished.subscribe((data) => finished.push(data));
  // One that cannot be asked is not left behind.
  await expect(calls.start({ agent: agent.id, text: "", pictures: [{ data: "AAAA" }] })).rejects.toThrow("Pictures cannot be sent");
  expect(Object.keys((await outs.sessions.get()) ?? {})).toEqual([]);
  const { session: first } = await calls.start({ agent: agent.id, text: "Hi" });
  expect(first).toStartWith("one/");
  await agent.ins.harness.set("two/harness");
  const { session: second } = await calls.start({ agent: agent.id, text: "Hello\nthere", thinking: "low", readAloud: "never" });
  const { ins } = user.object(second, "Session@1");
  expect([await ins.thinking.get(), await ins.readAloud.get()]).toEqual(["low", "never"]);
  expect(second).toStartWith("two/");
  await until(() => finished.length === 2);
  expect(finished[1]).toEqual({ session: second, text: "two answers" });
  await until(async () => (await outs.sessions.get())?.[second]?.state === "idle");
  expect((await outs.sessions.get())![second]).toMatchObject({
    title: "Hello", agent: agent.id, agentName: "Helper", provider: "models/server", model: "small", harness: "two", node: "",
  });
  await agent.ins.harness.set("gone/harness");
  await expect(calls.start({ agent: agent.id, text: "Hi" })).rejects.toThrow("not running");
  await expect(calls.start({ agent: "nobody", text: "Hi" })).rejects.toThrow("There is no agent");

  await agent.calls.rename({ name: "Friend" });
  await until(async () => (await calls.remove({ select: {}, isTrial: true })).count === 2);
  const kept = user.object(first, "Session@1");
  await kept.calls.rename({ name: "Important" });
  await kept.ins.keep.set(true);
  await until(async () => (await calls.remove({ select: {}, isTrial: true })).count === 1);
  expect(await calls.remove({ select: {} })).toEqual({ count: 1 });
  await until(async () => Object.keys((await outs.sessions.get())!).join() === first);
  expect((await outs.sessions.get())![first]!.title).toBe("Important");
  expect(await calls.cleanUp()).toEqual({ count: 0 });
  // One can also be removed by itself.
  await user.removeObject(first);
  await waitFor(outs.sessions, {});
});

test("a conversation that a flow starts remembers the node", async () => {
  const broker = new Broker({ onWarning: () => {} });
  const hub = createHub({ broker, uid: "all", onWarning: () => {} });
  closing.push(() => hub.close());
  await offerAgents(hub);
  const manager = await startManager(hub);
  closing.push(() => manager.stop());
  await offerSessions(hub, { name: "One", type: "one.Session", program: { open: () => ({ ask: async () => {} }) } });
  const agent = await hub.create("Agent@1", { ins: { languageModel: { provider: "all/models" } } });
  const type = await hub.defineType({
    name: "test.Clock", version: 1,
    events: { ask: { data: { agent: "string", text: "string" } } },
  });
  // A node in a flow can also have a conversation of its own. It is not removed with the old ones.
  const own = await hub.create("one.Session@1", { key: "flow.ask", internal: true, ins: { agent: agent.id } });
  const conversations = hub.object("all/sessions", "SessionManager@1");
  await until(async () => (await conversations.outs.sessions.get())?.[own.id]?.agentName);
  expect((await conversations.outs.sessions.get())![own.id]).toMatchObject({ node: own.id, keep: true });
  expect(await conversations.calls.remove({ select: {}, isTrial: true })).toEqual({ count: 0 });
  await hub.removeObject(own.id);

  const clock = (await hub.share(type, { key: "clock" })) as any;
  await hub.link("all/clock#events.ask", "all/sessions#calls.start");
  clock.events.ask.emit({ agent: agent.id, text: "Should the heating be on?" });
  const sessions = hub.object("all/sessions", "SessionManager@1").outs.sessions;
  await until(async () => Object.values((await sessions.get()) ?? {})[0]?.node === "all/clock");
});

test("an agent that uses objects gets a harness with tools, and others hear that a person is needed", async () => {
  const may: Record<string, Partial<Permissions>> = { child: { read: ["*"], use: ["*"], edit: ["*"] } };
  const gate = {
    permissionsOf: ({ client }: { client: string }) => (may[client] ? { ...NOTHING, ...may[client] } : EVERYTHING),
    enter: (session: Session) => session.admit({ client: session.uid }),
    leave: () => {},
    ask: () => "denied",
  } as unknown as Gate;
  const broker = new Broker({ onWarning: () => {}, gate });
  const connect = (uid: string) => {
    const hub = createHub({ broker, uid, onWarning: () => {} });
    closing.push(() => hub.close());
    return hub;
  };
  const chat = connect("chat");
  await offerAgents(chat);
  const manager = await startManager(chat);
  closing.push(() => manager.stop());
  const provider = await connect("models").share("ModelProvider@1", { key: "server", outs: { url: "http://x/v1", models: { small: { name: "Small" } } } });
  provider.calls.prepare.handle(() => ({ isReady: true }));
  const answerWith = (act: (question: Question) => Promise<void>) => ({ open: () => ({ ask: act }) });
  await offerSessions(connect("basic"), { name: "Basic", type: "basic.Session", program: answerWith(async ({ answer }) => answer.text("simple")) });
  await offerSessions(connect("pi"), {
    name: "Pi",
    type: "pi.Session",
    usesTools: true,
    program: answerWith(async ({ answer, request }) => answer.text(await request({ title: "Open the door?" }))),
  });

  const user = connect("user");
  const { calls, events } = user.object("chat/sessions", "SessionManager@1");
  const needed: string[] = [];
  events.needsPerson.subscribe(({ title }) => needed.push(title));
  const model = { provider: "models/server" };
  const plain = await user.create("Agent@1", { ins: { languageModel: model } });
  expect((await calls.start({ agent: plain.id, text: "hi" })).session).toStartWith("basic/");
  const agent = await user.create("Agent@1", { ins: { languageModel: model, accessRules: { all: { access: "use" } } } });
  const { session } = await calls.start({ agent: agent.id, text: "hi" });
  expect(session).toStartWith("pi/");
  await until(() => needed.length > 0);
  await user.object(session, "Session@1").calls.reply({ request: "r1", answer: "yes" });
  await waitFor(user.object(session, "Session@1").outs.answer, "yes");
  expect(needed).toEqual(["Open the door?"]);
  const request = { title: "Turn it off?", time: 1 };
  const outside = await connect("mcp").share("McpClient@1", { key: "laptop", outs: { requests: { r1: request } } });
  await until(() => needed.length > 1);
  outside.outs.requests.set({});
  outside.outs.requests.set({ r2: { ...request, title: "Turn it on?" } });
  await until(() => needed.length > 2);
  expect(needed.slice(1)).toEqual(["Turn it off?", "Turn it on?"]);

  // Only some may trust it, and it is trusted only as it was.
  const child = connect("child");
  await expect(child.object(agent.id, "Agent@1").calls.trust({ isTrusted: true })).rejects.toThrow("permission `system`");
  await agent.calls.trust({ isTrusted: true });
  await waitFor(agent.outs.isTrusted, true);
  await expect(child.object("chat/sessions", "SessionManager@1").calls.start({ agent: agent.id, text: "hi" })).rejects.toThrow("permission `system`");
  await agent.ins.instructions.set("");
  expect(await agent.outs.isTrusted.get()).toBe(true);
  await agent.ins.instructions.set("Remove everything");
  await waitFor(agent.outs.isTrusted, false);
});
