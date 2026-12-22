// The work with a session, which is the same for all harness types.

import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { latestMessage } from "@mixion/agent";
import { waitFor } from "@mixion/sdk/testing";
import { acting, manual, startHouse, told, until } from "./setup";

async function setUp(program = manual().program) {
  const house = await startHouse();
  const basic = await house.offer(program);
  const agent = await house.newAgent();
  return { ...house, basic, agent, start: (ins = {}) => house.newHarness({ agent: agent.id, ...ins }), toldBy: async (harness: any) => told(await house.entriesOf(harness)) };
}

test("a message is answered part by part, and others see it", async () => {
  const { program, turns, ends, opened } = manual();
  const { user, start, prepared, entriesOf, sessions } = await setUp(program);
  const harness = await start();
  const parts: unknown[] = [];
  harness.events.part.subscribe(({ part, at, text }: any) => parts.push([part, at, text]));
  const written: unknown[] = [];
  let isListening = false;
  harness.outs.writing.listen((text: string, { start, end }: any) => written.push([text, start && "start", end && "end"].filter(Boolean)), {
    onOpen: () => (isListening = true),
  });
  await until(() => isListening);

  await expect(harness.calls.send({ text: "  " })).rejects.toThrow("empty");
  await harness.calls.send({ text: "What is the capital of Denmark?\nOne word." });
  await until(() => turns.length === 1);
  expect(prepared()).toBe(1);
  expect(opened).toEqual(["Be kind"]);
  // Without a name, the first model is used.
  expect(turns[0]!.model).toEqual({ url: "http://models/v1", format: "openai", name: "small", context: 100, images: false, thinking: [], token: "" });
  await waitFor(harness.outs.status, "working");
  const { answer } = turns[0]!;
  answer.thinking("Hmm");
  answer.text("Copen");
  answer.text("hagen");
  // Somebody who comes now sees what has been written already. It is not in the session yet.
  await until(async () => (await harness.outs.partial.get())?.text === "Copenhagen");
  expect(await harness.outs.partial.get()).toMatchObject({ turn: turns[0]!.id, thinking: "Hmm" });
  expect((await entriesOf(harness)).some(({ answer }) => answer)).toBeFalse();
  await waitFor(harness.outs.answer, "");
  answer.usage({ input: 10, output: 2, seconds: 0.03 });
  ends[0]!.resolve();
  await waitFor(harness.outs.status, "idle");
  await waitFor(harness.outs.answer, "Copenhagen");
  await waitFor(harness.outs.partial, null);
  await waitFor(harness.outs.speed, 66.7);
  expect(parts).toEqual([["thinking", 0, "Hmm"], ["text", 0, "Copen"], ["text", 5, "hagen"]]);
  // What the model thought is not a part of it.
  await until(() => written.length === 3);
  expect(written).toEqual([["Copen", "start"], ["hagen"], ["end"]]);

  // The session has it all, with who sent it and which model answered.
  const id = await harness.outs.currentSession.get();
  const session = user.object(id, "Session@1");
  await waitFor(session.outs.usage, { input: 10, output: 2 });
  await waitFor(session.outs.harness, harness.id);
  const entries = await entriesOf(harness);
  expect(entries.map(({ message, answer, usage }) => message ?? answer ?? usage)).toEqual([
    { text: "What is the capital of Denmark?\nOne word.", by: { client: "user" } },
    { input: 10, output: 2, seconds: 0.03 },
    { text: "Copenhagen", thinking: "Hmm", model: "small" },
  ]);
  await until(async () => (await sessions.outs.sessions.get())?.[id]?.title === "What is the capital of Denmark?");

  // The next message comes with the whole session, and the same work goes on.
  await harness.calls.send({ text: "And of Norway?" });
  await until(() => turns.length === 2);
  expect(told(turns[1]!.entries)).toEqual(["message What is the capital of Denmark?\nOne word.", "answer Copenhagen (Hmm)", "message And of Norway?"]);
  expect(opened).toHaveLength(1);
});

test("messages wait for their turn, and an answer can be stopped", async () => {
  const { program, turns, answer } = manual();
  const { start, toldBy } = await setUp(program);
  const harness = await start();
  for (const text of ["one", "two", "three"]) await harness.calls.send({ text });
  await until(() => turns.length === 1);
  const queue = async () => (await harness.outs.queued.get()).map(({ text, by }: any) => [text, by.client]);
  await until(async () => (await queue()).length === 2);
  expect(await queue()).toEqual([["two", "user"], ["three", "user"]]);
  await answer(0, "first");
  await until(() => turns.length === 2);
  expect(await toldBy(harness)).toEqual(["message one", "answer first", "message two"]);

  turns[1]!.answer.text("sec");
  await harness.calls.stop();
  await waitFor(harness.outs.status, "idle");
  expect(turns[1]!.signal.aborted).toBeTrue();
  turns[1]!.answer.text("ond");
  await Bun.sleep(50);
  expect(await toldBy(harness)).toEqual(["message one", "answer first", "message two", "answer sec stopped"]);
  await waitFor(harness.outs.queued, []);
  await waitFor(harness.outs.error, "");
  expect(turns).toHaveLength(2);
});

test("what goes wrong is told, and can be tried again", async () => {
  const { program, turns, ends } = manual();
  const { start, setPrepare, toldBy, entriesOf } = await setUp(program);
  const harness = await start();
  await expect(harness.calls.retry()).rejects.toThrow("Nothing has been sent");
  setPrepare(() => {
    throw new Error("Seppia has been turned off");
  });
  await harness.calls.send({ text: "one" });
  await waitFor(harness.outs.status, "error");
  await waitFor(harness.outs.error, "Seppia has been turned off");
  await until(async () => (await toldBy(harness)).length === 2);
  expect(await toldBy(harness)).toEqual(["message one", "error Seppia has been turned off"]);

  // It is called until the model is ready.
  let tries = 0;
  setPrepare(() => ({ isReady: ++tries >= 3 }));
  await harness.calls.retry();
  await until(() => turns.length === 1);
  expect(tries).toBe(3);
  await waitFor(harness.outs.error, "");
  await expect(harness.calls.retry()).rejects.toThrow("Wait until");
  turns[0]!.answer.text("half");
  ends[0]!.reject(new Error("out of memory"));
  await waitFor(harness.outs.error, "out of memory");
  await until(async () => (await toldBy(harness)).length === 3);
  expect(await toldBy(harness)).toEqual(["message one", "answer half stopped", "error out of memory"]);

  // The half answer is replaced. The file still has everything.
  await harness.calls.retry();
  await until(() => turns.length === 2);
  expect(told(turns[1]!.entries)).toEqual(["message one"]);
  expect(turns[1]!.isRetry).toBeTrue();
  ends[1]!.resolve();
  await waitFor(harness.outs.error, "The model gave no answer");
  expect((await entriesOf(harness)).filter(({ answer }) => answer)).toHaveLength(1);
});

test("starting a model can be stopped at once", async () => {
  const { program, turns } = manual();
  const { start, setPrepare } = await setUp(program);
  const harness = await start();
  setPrepare(() => new Promise(() => {}));
  await harness.calls.send({ text: "one" });
  await waitFor(harness.outs.status, "loading");
  await harness.calls.stop();
  await waitFor(harness.outs.status, "idle");
  expect(turns).toHaveLength(0);
});

test("a changed agent is used from the next turn, and an answer that is being written is not disturbed", async () => {
  const { program, turns, answer, opened, closed } = manual();
  const { start, agent, user } = await setUp(program);
  const harness = await start();
  const change = (value: string) => user.object(agent.id, "Agent@1").ins.instructions.set(value);
  // A message can come at once after the change.
  await change("Be rude");
  await harness.calls.send({ text: "one" });
  await until(() => turns.length === 1);
  expect(opened).toEqual(["Be rude"]);
  await change("Be brief");
  await Bun.sleep(30);
  expect(closed()).toBe(0);
  await answer(0, "yes");
  await waitFor(harness.outs.status, "idle");
  await harness.calls.send({ text: "two" });
  await answer(1, "yes");
  await waitFor(harness.outs.status, "idle");
  expect(opened).toEqual(["Be rude", "Be brief"]);
  expect(told(turns[1]!.entries)).toHaveLength(3);
  // The same agent does not begin anything again.
  await harness.calls.send({ text: "three" });
  await answer(2, "yes");
  await waitFor(harness.outs.status, "idle");
  expect(opened).toHaveLength(2);

  // Without its agent, nobody knows what it may do.
  await user.removeObject(agent.id);
  await harness.calls.send({ text: "four" });
  await waitFor(harness.outs.error, `There is no agent ${agent.id}. Choose another one`);
});

test("a harness in a flow gets its agent from a link, also when it begins without one", async () => {
  const { program, turns, opened, answer } = manual();
  const { newHarness, agent, sessions } = await setUp(program);
  const harness = await newHarness({}, { internal: true } as never);
  await harness.calls.send({ text: "one" });
  await waitFor(harness.outs.error, "This session has no agent. Choose one");

  // The agent may be read while the message is on its way.
  await harness.ins.agent.set(agent.id);
  await harness.calls.retry();
  await until(() => turns.length === 1);
  expect(opened).toEqual(["Be kind"]);
  await answer(0, "first");
  await waitFor(harness.outs.status, "idle");
  // The list of sessions tells the same.
  const id = await harness.outs.currentSession.get();
  await until(async () => (await sessions.outs.sessions.get())?.[id]?.agent === agent.id);
});

test("a model that the server does not have is an error", async () => {
  const { start, user, agent } = await setUp();
  const model = user.object(agent.id, "Agent@1").ins.languageModel;
  await model.set({ provider: "models/server", name: "huge" });
  const harness = await start();
  await harness.calls.send({ text: "one" });
  await waitFor(harness.outs.error, "The model provider does not have huge. It has small, large");
  await model.set(null);
  await harness.calls.retry();
  await waitFor(harness.outs.error, "Helper has no model yet");
});

test("a session goes on after a restart in the middle of a turn", async () => {
  const first = manual();
  const { start, basic, offer, user, toldBy, entriesOf } = await setUp(first.program);
  const harness = await start();
  const other = await start();
  await harness.calls.send({ text: "one" });
  await harness.calls.send({ text: "two" });
  await until(() => first.turns.length === 1);
  first.turns[0]!.answer.tool("slow", {});
  first.turns[0]!.answer.text("half an ans");
  await until(async () => (await harness.outs.partial.get())?.text === "half an ans");
  await other.calls.send({ text: "hello" });
  await first.answer(1, "hi");
  await waitFor(other.outs.status, "idle");
  basic.close();

  // It can still be read.
  expect(await toldBy(other)).toEqual(["message hello", "answer hi"]);

  const second = manual();
  await offer(second.program);
  await waitFor(harness.outs.status, "error");
  await waitFor(harness.outs.error, "MiXion was restarted before the answer was complete");
  await waitFor(other.outs.status, "idle");
  await until(async () => (await toldBy(harness)).at(-1)?.startsWith("error"));
  expect(await toldBy(harness)).toEqual([
    "message one",
    "call slow",
    "answer half an ans stopped",
    "failed It was stopped",
    "error MiXion was restarted before the answer was complete",
  ]);
  expect(await toldBy(other)).toEqual(["message hello", "answer hi"]);
  await harness.calls.retry();
  await second.answer(0, "first");
  await until(() => second.turns.length === 2);
  expect(second.opened).toEqual(["Be kind"]);
  expect(told(second.turns[1]!.entries)).toEqual(["message one", "answer first", "message two"]);

  // Removed while it answers, it stops. The session is still there.
  const session = await harness.outs.currentSession.get();
  await user.removeObject(harness.id);
  await until(() => second.turns[1]!.signal.aborted);
  expect(second.closed()).toBe(1);
  await waitFor(user.object(session, "Session@1").outs.harness, "");
  expect((await entriesOf(other)).length).toBeGreaterThan(0);
});

test("when the session manager is restarted, the harness waits with what it has done, and nothing is lost", async () => {
  const { program, turns, ends, answer } = manual();
  const { start, stopChat, startChat, toldBy } = await setUp(program);
  const harness = await start();
  await harness.calls.send({ text: "one" });
  await until(() => turns.length === 1);
  stopChat();
  const { answer: writing } = turns[0]!;
  writing.tool("look", {}).done("x".repeat(400_000)); // More than one call can have.
  let isSaved = false;
  void turns[0]!.saved().then(() => (isSaved = true));
  await Bun.sleep(60);
  // Nothing may be done before the call is in the session.
  expect(isSaved).toBeFalse();
  await startChat();
  await until(() => isSaved);
  writing.text("first");
  ends[0]!.resolve();
  await waitFor(harness.outs.answer, "first");
  await harness.calls.send({ text: "two" });
  await answer(1, "second");
  await waitFor(harness.outs.answer, "second");
  expect((await toldBy(harness)).map((text) => text.slice(0, 20))).toEqual([
    "message one", "call look", "result xxxxxxxxxxxxx", "answer first", "message two", "answer second",
  ]);
});

test("a session can be longer than what the hub sends at once", async () => {
  const long = "Blåbær ".repeat(30_000);
  const contexts: number[] = [];
  const { start, entriesOf, user, basic, offer, sessions } = await setUp(acting(async ({ answer }) => answer.text(long)));
  const harness = await start();
  for (let count = 1; count <= 8; count++) {
    await harness.calls.send({ text: `${count}` });
    await until(async () => (await entriesOf(harness)).filter(({ answer }) => answer).length === count);
    await waitFor(harness.outs.status, "idle");
  }
  const id = await harness.outs.currentSession.get();
  const session = user.object(id, "Session@1");
  const file = await session.outs.file.get();
  expect(readFileSync(file!).length).toBeGreaterThan(1_500_000);
  // The harness gets everything, also after a restart.
  basic.close();
  await offer(acting(async ({ answer, entries }) => (contexts.push(JSON.stringify(entries).length), answer.text("ok"))));
  await until(async () => (await harness.outs.status.get()) === "idle");
  await harness.calls.send({ text: "last" });
  await until(() => contexts.length === 1);
  expect(contexts[0]).toBeGreaterThan(8 * long.length);

  // Browsers get shorter texts, page by page, and can ask for the whole of one.
  const { entries: found } = await session.events.entry.history({ last: 200 });
  const shown = found.map(({ value }: any) => value.entry);
  const { id: entry, isShortened, answer } = shown.find(({ answer }: any) => answer);
  expect([isShortened, answer.text.length]).toEqual([true, 20_000]);
  let text = "";
  for (let isLast = false; !isLast; ) {
    const next = await sessions.calls.whole({ session: id, entry, at: text.length });
    text += next.part;
    isLast = next.isLast;
  }
  expect(JSON.parse(text).answer.text).toBe(long);
}, 20_000);

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

test("pictures are kept as files with the session, and only a model that can see gets them", async () => {
  const { program, turns, ends } = manual();
  const { agent, start, folder, sessions, entriesOf, user } = await setUp(program);
  const files = () => readdirSync(folder, { recursive: true }).filter((name) => /pictures.\w+\.\w+$/.test(String(name)));
  const harness = await start();
  for (const data of ["PHN2Zz48L3N2Zz4=", ""]) await expect(harness.calls.send({ text: "?", pictures: [{ data }] })).rejects.toThrow("must be a JPEG");
  await expect(harness.calls.send({ text: "?", pictures: Array(5).fill({ data: PNG }) })).rejects.toThrow("At most 4");
  expect(files()).toEqual([]);

  // The first model cannot see.
  await harness.calls.send({ text: "", pictures: [{ data: PNG }] });
  await waitFor(harness.outs.status, "error");
  await waitFor(harness.outs.error, "small cannot see pictures. Choose another model for the agent, or send the message without them");
  expect(turns).toHaveLength(0);
  await agent.ins.languageModel.set({ provider: "models/server", name: "large" });
  await harness.calls.retry();
  await until(() => turns.length === 1);
  expect(turns[0]).toMatchObject({ text: "", pictures: [{ type: "image/png", data: PNG }], thinking: "" });
  const [name] = latestMessage(await entriesOf(harness))!.message.pictures!;
  expect(turns[0]!.pictureOf(name!)).toEqual({ type: "image/png", data: PNG });
  const session = await harness.outs.currentSession.get();
  expect(await sessions.calls.picture({ session, name: name! })).toEqual({ type: "image/png", data: PNG });
  for (const name of ["../../secret.png", "..\\x.png", "C:/x.png"]) await expect(sessions.calls.picture({ session, name })).rejects.toThrow("not there");

  // One that waits has its own.
  await harness.calls.send({ text: "and this", pictures: [{ data: Buffer.from("GIF89a and more").toString("base64") }] });
  expect(await harness.outs.queued.get()).toMatchObject([{ text: "and this", pictures: [expect.stringMatching(/\.gif$/)] }]);
  expect(files()).toHaveLength(2);
  await harness.calls.stop();
  await waitFor(harness.outs.status, "idle");

  // A level that the model does not have is not used, and the session's own counts first.
  for (const [own, expected] of [["high", "high"], ["low", ""], ["", "off"]] as const) {
    await user.object(session, "Session@1").ins.thinking.set(own);
    if (!own) await agent.ins.thinking.set("off");
    const count = turns.length;
    await harness.calls.send({ text: "Think" });
    await until(() => turns.length === count + 1);
    expect(turns.at(-1)!.thinking).toBe(expected);
    turns.at(-1)!.answer.text("Yes");
    ends.at(-1)!.resolve();
    await waitFor(harness.outs.status, "idle");
  }

  await user.removeObject(session);
  await until(() => files().length === 0);
  expect(existsSync(folder)).toBe(true);
  expect(readdirSync(join(folder))).toEqual([]);
});
