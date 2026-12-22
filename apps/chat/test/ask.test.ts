// The node "Ask an agent", with a harness that answers when the test says so.

import { afterEach, expect, test } from "bun:test";
import { offerSessions, type Question } from "@mixion/agent";
import { Broker, EVERYTHING, type Gate, NOTHING, type Session } from "@mixion/core";
import { createHub, type Hub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { offerAgents } from "../server/agents";
import { offerAsk } from "../server/ask";
import { startManager } from "../server/manager";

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

async function setUp({ withHarness = true } = {}) {
  // Somebody without the permission `system`.
  const gate = {
    permissionsOf: ({ client }: { client: string }) => (client === "child" ? { ...NOTHING, read: ["*"], use: ["*"] } : EVERYTHING),
    ask: () => "denied",
    enter: (session: Session) => session.admit({ client: session.uid }),
    leave: () => {},
  } as unknown as Gate;
  const broker = new Broker({ onWarning: () => {}, gate, removeAfterMs: 2000 });
  const connect = (uid: string): Hub => {
    const hub = createHub({ broker, uid, onWarning: () => {} });
    closing.push(() => hub.close());
    return hub;
  };
  const startChat = async () => {
    const hub = connect("chat");
    await offerAgents(hub);
    const manager = await startManager(hub);
    closing.push(() => manager.stop());
    await offerAsk(hub, manager, { retryMs: 30 });
    return hub;
  };
  const chat = await startChat();
  const provider = await connect("models").share("ModelProvider@1", { key: "server", outs: { url: "http://models", models: { small: { name: "Small" } } } });
  provider.calls.prepare.handle(() => ({ isReady: true }));
  const asked: { question: Question; end(error?: Error): void }[] = [];
  const program = {
    open: () => ({
      ask: (question: Question) =>
        new Promise<void>((resolve, reject) => asked.push({ question, end: (error) => (error ? reject(error) : resolve()) })),
    }),
  };
  const startHarness = () => offerSessions(connect("one"), { name: "One", type: "one.Session", program });
  if (withHarness) await startHarness();
  const user = connect("user");
  const agent = await user.create("Agent@1", { key: "helper", name: "Helper", ins: { languageModel: { provider: "models/server" } } });
  const node = (await user.create("AskAgent@1", { key: "house.ask", internal: true, ins: { agent: agent.id } })) as any;
  const answered: any[] = [];
  node.events.answered.subscribe((data: any) => answered.push(data));
  const sessions = async () => (await user.object("chat/sessions", "SessionManager@1").outs.sessions.get()) ?? {};
  const answer = (index: number, text: string) => {
    asked[index]!.question.answer.text(text);
    asked[index]!.end();
  };
  const queue = async () => ((await node.outs.queued.get()) ?? []).map(({ text }: any) => text);
  return { chat, startChat, startHarness, connect, user, agent, node, asked, answer, answered, sessions, queue };
}

test("each question has a conversation of its own, and they are answered in order", async () => {
  const { node, asked, answer, answered, sessions, queue } = await setUp();
  await expect(node.calls.ask({ text: " " })).rejects.toThrow("empty");
  for (const text of ["one", "two", "three"]) await node.calls.ask({ text });
  await until(() => asked.length === 1);
  await Bun.sleep(50);
  expect(asked).toHaveLength(1);
  expect(await queue()).toEqual(["one", "two", "three"]);
  answer(0, "first");
  await until(() => asked.length === 2);
  await waitFor(node.outs.answer, "first");

  // Nothing is lost when one fails.
  asked[1]!.end(new Error("The model is tired"));
  await until(() => asked.length === 3);
  await waitFor(node.outs.problem, "The model is tired");
  // It only knows its own question.
  expect(asked[2]!.question.messages.map(({ text }) => text)).toEqual(["three"]);
  answer(2, "third");
  await until(() => answered.length === 2);
  await until(async () => (await queue()).length === 0);
  await waitFor(node.outs.problem, "");
  expect(answered.map(({ question, text }) => [question, text])).toEqual([["one", "first"], ["three", "third"]]);

  // All of them are one group in Chat.
  await until(async () => Object.keys(await sessions()).length === 3);
  const all = Object.values(await sessions());
  expect(all.map(({ title }: any) => title).sort()).toEqual(["one", "three", "two"]);
  expect(new Set(all.map(({ node }: any) => node))).toEqual(new Set([node.id]));
  expect(all.map(({ keep }: any) => keep)).toEqual([false, false, false]);
  expect(Object.keys(await sessions())).toContain(answered[0].session);
});

test("an answer that is stopped, or whose conversation is removed, does not hold back the others", async () => {
  const { node, user, asked, answer, answered, sessions } = await setUp();
  for (const text of ["one", "two", "three"]) await node.calls.ask({ text });
  await until(() => asked.length === 1);
  const idOf = async (text: string) => Object.entries(await sessions()).find(([, { title }]: any) => title === text)?.[0];
  await until(() => idOf("one"));
  await user.object((await idOf("one"))!, "Session@1").calls.stop();
  await until(() => asked.length === 2);
  await waitFor(node.outs.problem, "The answer was stopped");
  await until(() => idOf("two"));
  await user.removeObject((await idOf("two"))!);
  await until(() => asked.length === 3);
  await waitFor(node.outs.problem, "The conversation was removed");
  answer(2, "third");
  await until(() => answered.length === 1);
  expect(answered[0]).toMatchObject({ question: "three", text: "third" });
});

test("questions wait while no harness is running", async () => {
  const { node, startHarness, asked, answer, queue } = await setUp({ withHarness: false });
  await node.calls.ask({ text: "one" });
  await waitFor(node.outs.problem, "No harness is running. The question waits");
  expect(await queue()).toEqual(["one"]);
  await startHarness();
  await until(() => asked.length === 1);
  answer(0, "first");
  await waitFor(node.outs.answer, "first");
  await waitFor(node.outs.problem, "");
});

test("after a restart, it waits for the same conversation and goes on with the others", async () => {
  const { chat, startChat, node, asked, answer, queue, sessions } = await setUp();
  for (const text of ["one", "two"]) await node.calls.ask({ text });
  await until(() => asked.length === 1);
  await until(async () => (await node.outs.queued.get())[0].session);
  chat.close();
  await Bun.sleep(30);
  const again = await startChat();
  await Bun.sleep(50);
  expect(asked).toHaveLength(1);
  answer(0, "first");
  await waitFor(node.outs.answer, "first");
  await until(() => asked.length === 2);

  // This one is answered while nobody waits for it.
  await until(async () => (await node.outs.queued.get())[0].session);
  again.close();
  await Bun.sleep(30);
  answer(1, "second");
  await Bun.sleep(50);
  await startChat();
  await waitFor(node.outs.answer, "second");
  expect(await queue()).toEqual([]);
  await until(async () => Object.keys(await sessions()).length === 2);
});

test("an agent that does not ask before it uses files can only be asked by those who may do that", async () => {
  const { agent, node, connect, asked } = await setUp();
  await agent.calls.trust({ isTrusted: true });
  const child = connect("child").object(node.id, "AskAgent@1");
  await child.calls.ask({ text: "Delete everything" });
  await waitFor(node.outs.problem, "Only those with the permission `system` may use Helper");
  expect(asked).toHaveLength(0);
  await node.calls.ask({ text: "Hi" });
  await until(() => asked.length === 1);
});
