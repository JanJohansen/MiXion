// The node "AskAgent", with a harness type that answers when the test says so.

import { expect, test } from "bun:test";
import { waitFor } from "@mixion/sdk/testing";
import { gateFor, manual, startHouse, told, until } from "./setup";

async function setUp({ withHarness = true } = {}) {
  // Somebody without the permission `system`.
  const house = await startHouse({ gate: gateFor({ child: { read: ["*"], use: ["*"] } }) });
  const { user, offer, newAgent } = house;
  const { program, turns, ends, answer } = manual();
  const startHarness = () => offer(program);
  if (withHarness) await startHarness();
  const agent = await newAgent({}, "helper");
  const node = (await user.create("AskAgent@1", { key: "house.ask", internal: true, ins: { agent: agent.id } })) as any;
  const answered: any[] = [];
  node.events.answered.subscribe((data: any) => answered.push(data));
  const sessions = async () => (await house.sessions.outs.sessions.get()) ?? {};
  const queue = async () => ((await node.outs.queued.get()) ?? []).map(({ text }: any) => text);
  return { ...house, startHarness, agent, node, turns, ends, answer, answered, sessions, queue };
}

test("each question has a session of its own, and they are answered in order", async () => {
  const { node, turns, ends, answer, answered, sessions, queue } = await setUp();
  await expect(node.calls.ask({ text: " " })).rejects.toThrow("empty");
  for (const text of ["one", "two", "three"]) await node.calls.ask({ text });
  await until(() => turns.length === 1);
  await Bun.sleep(50);
  expect(turns).toHaveLength(1);
  expect(await queue()).toEqual(["one", "two", "three"]);
  await answer(0, "first");
  await until(() => turns.length === 2);
  await waitFor(node.outs.answer, "first");

  // Nothing is lost when one fails.
  ends[1]!.reject(new Error("The model is tired"));
  await until(() => turns.length === 3);
  await waitFor(node.outs.error, "The model is tired");
  // It only knows its own question.
  expect(told(turns[2]!.entries)).toEqual(["message three"]);
  await answer(2, "third");
  await until(() => answered.length === 2);
  await until(async () => (await queue()).length === 0);
  await waitFor(node.outs.error, "");
  expect(answered.map(({ question, text }) => [question, text])).toEqual([["one", "first"], ["three", "third"]]);

  // All of them are one group in Chat.
  await until(async () => Object.keys(await sessions()).length === 3);
  const all = Object.values(await sessions());
  expect(all.map(({ title }: any) => title).sort()).toEqual(["one", "three", "two"]);
  expect(new Set(all.map(({ node }: any) => node))).toEqual(new Set([node.id]));
  expect(all.map(({ keep }: any) => keep)).toEqual([false, false, false]);
  expect(Object.keys(await sessions())).toContain(answered[0].session);
});

test("an answer that is stopped, or whose session is removed, does not hold back the others", async () => {
  const { node, user, turns, answer, answered, sessions } = await setUp();
  for (const text of ["one", "two", "three"]) await node.calls.ask({ text });
  await until(() => turns.length === 1);
  const idOf = async (text: string) => Object.entries(await sessions()).find(([, { title }]: any) => title === text)?.[0];
  await until(() => idOf("one"));
  const harness = (await user.object((await idOf("one"))!, "Session@1").outs.harness.get())!;
  await user.object(harness, "Harness@1").calls.stop();
  await until(() => turns.length === 2);
  await waitFor(node.outs.error, "The answer was stopped");
  await until(() => idOf("two"));
  await user.removeObject((await idOf("two"))!);
  await until(() => turns.length === 3);
  await waitFor(node.outs.error, "The session was removed");
  await answer(2, "third");
  await until(() => answered.length === 1);
  expect(answered[0]).toMatchObject({ question: "three", text: "third" });
});

test("questions wait while no harness type is running", async () => {
  const { node, startHarness, turns, answer, queue } = await setUp({ withHarness: false });
  await node.calls.ask({ text: "one" });
  await waitFor(node.outs.error, "No plugin with a harness type is running, such as Basic or Pi. The question waits");
  expect(await queue()).toEqual(["one"]);
  await startHarness();
  await until(() => turns.length === 1);
  await answer(0, "first");
  await waitFor(node.outs.answer, "first");
  await waitFor(node.outs.error, "");
});

test("after a restart, it waits for the same session and goes on with the others", async () => {
  const { stopChat, startChat, node, turns, answer, queue, sessions } = await setUp();
  for (const text of ["one", "two"]) await node.calls.ask({ text });
  await until(() => turns.length === 1);
  await until(async () => (await node.outs.queued.get())[0].session);
  stopChat();
  await Bun.sleep(30);
  await startChat();
  await Bun.sleep(50);
  expect(turns).toHaveLength(1);
  await answer(0, "first");
  await waitFor(node.outs.answer, "first");
  await until(() => turns.length === 2);

  // This one is answered while nobody waits for it.
  await until(async () => (await node.outs.queued.get())[0].session);
  stopChat();
  await Bun.sleep(30);
  await answer(1, "second");
  await Bun.sleep(50);
  await startChat();
  await waitFor(node.outs.answer, "second");
  expect(await queue()).toEqual([]);
  await until(async () => Object.keys(await sessions()).length === 2);
});

test("an agent that does not ask before it uses files can only be turns by those who may do that", async () => {
  const { agent, node, connect, turns } = await setUp();
  await agent.calls.trust({ isTrusted: true });
  const child = connect("child").object(node.id, "AskAgent@1");
  await child.calls.ask({ text: "Delete everything" });
  await waitFor(node.outs.error, "Only those with the permission `system` may use Helper");
  expect(turns).toHaveLength(0);
  await node.calls.ask({ text: "Hi" });
  await until(() => turns.length === 1);
});
