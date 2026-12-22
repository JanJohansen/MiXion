// Conversations with a harness that does what the test says.

import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Broker } from "@mixion/core";
import { createHub, type Hub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { type HarnessProgram, offerSessions, type Question } from "../src";

const closing: { close(): void }[] = [];
afterEach(() => {
  for (const item of closing.splice(0).reverse()) item.close();
});
function connect(broker: Broker, uid: string): Hub {
  const hub = createHub({ broker, uid, onWarning: () => {} });
  closing.push(hub);
  return hub;
}

/** A harness where the test writes the answers. */
function manual() {
  const questions: Question[] = [];
  const ends: { resolve(): void; reject(error: Error): void }[] = [];
  const opened: string[] = [];
  let closed = 0;
  const program: HarnessProgram = {
    open({ definition }) {
      opened.push(definition.instructions ?? "");
      return {
        ask(question) {
          questions.push(question);
          return new Promise((resolve, reject) => ends.push({ resolve, reject }));
        },
        close: () => void closed++,
      };
    },
  };
  return { program, questions, ends, opened, closed: () => closed };
}

async function setUp({ program, folder, broker = new Broker({ onWarning: () => {} }) }: { program: HarnessProgram; folder?: string; broker?: Broker }) {
  const models = connect(broker, "models");
  const provider = await models.share("ModelProvider@1", {
    key: "server",
    outs: { url: "http://models/v1", models: { small: { name: "Small", context: 100 }, large: { name: "Large", images: true, thinking: ["off", "high"] } } },
  });
  let prepared = 0;
  let prepare = (): { isReady: boolean } | Promise<{ isReady: boolean }> => ({ isReady: true });
  provider.calls.prepare.handle(() => (prepared++, prepare()));

  const owner = connect(broker, "owner");
  const agent = await owner.share("Agent@1", {
    key: "agent",
    name: "Helper",
    ins: { languageModel: { provider: "models/server" }, instructions: "Be kind" },
  });
  const user = connect(broker, "user");
  const harness = connect(broker, "basic");
  await offerSessions(harness, { name: "Test", type: "test.Session", program, saveMs: 20, folder });
  const start = async (ins = {}) => (await user.create("test.Session@1", { ins: { agent: "owner/agent", ...ins } })) as any;
  return { broker, provider, agent, user, harness, start, prepared: () => prepared, setPrepare: (next: typeof prepare) => (prepare = next) };
}

async function until(condition: () => unknown | Promise<unknown>): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (await condition()) return;
    await Bun.sleep(10);
  }
  throw new Error(`Did not happen in time: ${condition}`);
}
const messagesOf = async (session: any) =>
  Object.values((await session.outs.messages.get()) ?? {}).map(({ role, text, thinking, isStopped }: any) =>
    [role, text, thinking && `(${thinking})`, isStopped && "stopped"].filter(Boolean).join(" "),
  );

test("a question is answered piece by piece, and others see it", async () => {
  const { program, questions, ends, opened } = manual();
  const { user, start, prepared } = await setUp({ program });
  const harness = user.object("basic/harness", "Harness@1");
  expect(await harness.outs.sessionType.get()).toBe("test.Session@1");
  const session = await start();
  const pieces: unknown[] = [];
  session.events.piece.subscribe(({ part, at, text }: any) => pieces.push([part, at, text]));
  const written: unknown[] = [];
  let isListening = false;
  session.outs.writing.listen((text: string, { start, end }: any) => written.push([text, start && "start", end && "end"].filter(Boolean)), {
    onOpen: () => (isListening = true),
  });
  await until(() => isListening);
  expect(await session.outs.definition.get()).toEqual({
    name: "Helper",
    harness: "",
    model: { provider: "models/server" },
    instructions: "Be kind",
    thinking: "",
  });

  await expect(session.calls.send({ text: "  " })).rejects.toThrow("empty");
  await session.calls.send({ text: "What is the capital of Denmark?\nOne word." });
  await until(() => questions.length === 1);
  expect(prepared()).toBe(1);
  expect(opened).toEqual(["Be kind"]);
  // Without a name, the first model is used.
  expect(questions[0]!.model).toEqual({ url: "http://models/v1", format: "openai", name: "small", context: 100, images: false, thinking: [], token: "" });
  await waitFor(session.outs.state, "working");
  questions[0]!.answer.thinking("Hmm");
  questions[0]!.answer.text("Copen");
  questions[0]!.answer.text("hagen");
  // Somebody who comes now sees what has been written already.
  await until(async () => (await messagesOf(session))[1] === "assistant Copenhagen (Hmm)");
  await waitFor(session.outs.answer, "");
  questions[0]!.answer.usage({ input: 10, output: 2, seconds: 0.03 });
  ends[0]!.resolve();
  await waitFor(session.outs.state, "idle");
  await waitFor(session.outs.answer, "Copenhagen");
  await waitFor(session.outs.usage, { input: 10, output: 2 });
  await waitFor(session.outs.speed, 66.7);
  expect(pieces).toEqual([["thinking", 0, "Hmm"], ["text", 0, "Copen"], ["text", 5, "hagen"]]);
  // What the model thought is not a part of it.
  await until(() => written.length === 3);
  expect(written).toEqual([["Copen", "start"], ["hagen"], ["end"]]);
  await until(async () => {
    const found = user.discover("Session", { id: session.id });
    await found.ready;
    found.stop();
    return found.objects[0]?.descriptor.name === "What is the capital of Denmark?";
  });

  // The next question comes with the whole conversation, and the same one goes on.
  await session.calls.send({ text: "And of Norway?" });
  await until(() => questions.length === 2);
  expect(questions[1]!.messages.map(({ text }) => text)).toEqual([
    "What is the capital of Denmark?\nOne word.",
    "Copenhagen",
    "And of Norway?",
  ]);
  expect(opened).toHaveLength(1);
});

test("questions wait for their turn, and an answer can be stopped", async () => {
  const { program, questions, ends } = manual();
  const { start } = await setUp({ program });
  const session = await start();
  for (const text of ["one", "two", "three"]) await session.calls.send({ text });
  await until(() => questions.length === 1);
  await waitFor(session.outs.queued, ["two", "three"]);
  questions[0]!.answer.text("first");
  ends[0]!.resolve();
  await until(() => questions.length === 2);
  expect(await messagesOf(session)).toEqual(["user one", "assistant first", "user two"]);

  questions[1]!.answer.text("sec");
  await session.calls.stop();
  await waitFor(session.outs.state, "idle");
  expect(questions[1]!.signal.aborted).toBeTrue();
  questions[1]!.answer.text("ond");
  await Bun.sleep(50);
  expect(await messagesOf(session)).toEqual(["user one", "assistant first", "user two", "assistant sec stopped"]);
  await waitFor(session.outs.queued, []);
  await waitFor(session.outs.problem, "");
  expect(questions).toHaveLength(2);
});

test("what goes wrong is told, and can be tried again", async () => {
  const { program, questions, ends } = manual();
  const { start, setPrepare } = await setUp({ program });
  const session = await start();
  await expect(session.calls.retry()).rejects.toThrow("Nothing has been asked");
  setPrepare(() => {
    throw new Error("Seppia has been turned off");
  });
  await session.calls.send({ text: "one" });
  await waitFor(session.outs.state, "failed");
  await waitFor(session.outs.problem, "Seppia has been turned off");
  expect(await messagesOf(session)).toEqual(["user one"]);

  // It is called until the model is ready.
  let tries = 0;
  setPrepare(() => ({ isReady: ++tries >= 3 }));
  await session.calls.retry();
  await until(() => questions.length === 1);
  expect(tries).toBe(3);
  await waitFor(session.outs.problem, "");
  await expect(session.calls.retry()).rejects.toThrow("Wait until");
  questions[0]!.answer.text("half");
  ends[0]!.reject(new Error("out of memory"));
  await waitFor(session.outs.problem, "out of memory");
  expect(await messagesOf(session)).toEqual(["user one", "assistant half stopped"]);

  // The half answer is replaced.
  await session.calls.retry();
  await until(() => questions.length === 2);
  expect(questions[1]!.messages).toHaveLength(1);
  ends[1]!.resolve();
  await waitFor(session.outs.problem, "The model gave no answer");
});

test("starting a model can be stopped at once", async () => {
  const { program, questions } = manual();
  const { start, setPrepare } = await setUp({ program });
  const session = await start();
  setPrepare(() => new Promise(() => {}));
  await session.calls.send({ text: "one" });
  await waitFor(session.outs.state, "loading");
  await session.calls.stop();
  await waitFor(session.outs.state, "idle");
  expect(questions).toHaveLength(0);
});

test("a changed agent is used by new conversations, and by others when somebody says so", async () => {
  const { program, questions, ends, opened, closed } = manual();
  const { start, agent, user } = await setUp({ program });
  const session = await start();
  const change = (value: string) => user.object("owner/agent", "Agent@1").ins.instructions.set(value);
  await change("Be rude");
  await waitFor(session.outs.outdated, true);
  await session.calls.send({ text: "one" });
  await until(() => questions.length === 1);
  expect(opened).toEqual(["Be kind"]);
  await expect(session.calls.update()).rejects.toThrow("Wait until");
  questions[0]!.answer.text("first");
  ends[0]!.resolve();
  await waitFor(session.outs.state, "idle");

  await session.calls.update();
  await waitFor(session.outs.outdated, false);
  expect(closed()).toBe(1);
  await session.calls.send({ text: "two" });
  await until(() => questions.length === 2);
  expect(opened).toEqual(["Be kind", "Be rude"]);
  await change("Be kind");
  await waitFor(session.outs.outdated, true);
  await change("Be rude");
  await waitFor(session.outs.outdated, false);

  // A conversation can go on without its agent, but not begin with one that is not there.
  await agent.remove();
  ends[1]!.resolve();
  await expect(start()).rejects.toThrow("There is no agent owner/agent");
});

test("a conversation in a flow gets its agent from a link, also when it begins without one", async () => {
  const { program, questions, ends, opened } = manual();
  const { start, agent } = await setUp({ program });
  const session = await start({ agent: null });
  await session.calls.send({ text: "one" });
  await waitFor(session.outs.problem, "A conversation needs an agent");
  expect(await session.outs.definition.get()).toBeNull();

  // The agent may be read while the question is on its way.
  await session.ins.agent.set(agent.id);
  await session.calls.retry();
  await until(() => questions.length === 1);
  expect(opened).toEqual(["Be kind"]);
  questions[0]!.answer.text("first");
  ends[0]!.resolve();
  await waitFor(session.outs.state, "idle");
  await waitFor(session.outs.outdated, false);
});

test("a conversation in a flow uses a changed agent from the next question", async () => {
  const { program, questions, ends, opened, closed } = manual();
  const { user, agent } = await setUp({ program });
  const session = (await user.create("test.Session@1", { internal: true, ins: { agent: agent.id } })) as any;
  const change = (value: string) => user.object("owner/agent", "Agent@1").ins.instructions.set(value);
  const answer = async (index: number) => {
    await until(() => questions.length === index + 1);
    questions[index]!.answer.text("yes");
    ends[index]!.resolve();
    await waitFor(session.outs.state, "idle");
  };
  // A question can come at once after the change.
  await change("Be rude");
  await session.calls.send({ text: "one" });
  await until(() => questions.length === 1);
  expect(opened).toEqual(["Be rude"]);
  // An answer that is being written is not disturbed.
  await change("Be brief");
  await waitFor(session.outs.outdated, true);
  expect(closed()).toBe(0);
  await answer(0);
  await session.calls.send({ text: "two" });
  await answer(1);
  expect(opened).toEqual(["Be rude", "Be brief"]);
  expect(questions[1]!.messages).toHaveLength(3);
  await waitFor(session.outs.outdated, false);
  // The same agent does not begin anything again, and it can go on without it.
  await agent.remove();
  await session.calls.send({ text: "three" });
  await answer(2);
  expect(opened).toHaveLength(2);
});

test("a model that the server does not have is an error", async () => {
  const { program } = manual();
  const { start, user } = await setUp({ program });
  const model = user.object("owner/agent", "Agent@1").ins.languageModel;
  await model.set({ provider: "models/server", name: "huge" });
  const session = await start();
  await session.calls.send({ text: "one" });
  await waitFor(session.outs.problem, "The model server does not have huge. It has small, large");
  await model.set(null);
  await expect(start()).rejects.toThrow("Helper has no model yet");
});

test("a conversation goes on after a restart", async () => {
  const first = manual();
  const { start, broker, harness, user } = await setUp({ program: first.program });
  const session = await start();
  const other = await start();
  await session.calls.send({ text: "one" });
  await session.calls.send({ text: "two" });
  await until(() => first.questions.length === 1);
  first.questions[0]!.answer.text("half an ans");
  await until(async () => (await messagesOf(session)).length === 2);
  await other.calls.send({ text: "hello" });
  await until(() => first.questions.length === 2);
  first.questions[1]!.answer.text("hi");
  first.ends[1]!.resolve();
  await waitFor(other.outs.state, "idle");
  harness.close();

  // It can still be read.
  await until(async () => (await messagesOf(other)).join() === "user hello,assistant hi");

  const second = manual();
  await offerSessions(connect(broker, "basic"), { name: "Test", type: "test.Session", program: second.program });
  await waitFor(session.outs.state, "failed");
  await waitFor(session.outs.problem, "MiXion was restarted before the answer was complete");
  await waitFor(other.outs.state, "idle");
  await waitFor(other.outs.messages, await other.outs.messages.get());
  await session.calls.retry();
  await until(() => second.questions.length === 1);
  expect(second.opened).toEqual(["Be kind"]);
  second.questions[0]!.answer.text("first");
  second.ends[0]!.resolve();
  await until(() => second.questions.length === 2);
  expect(second.questions[1]!.messages.map(({ text }) => text)).toEqual(["one", "first", "two"]);

  // Removed while it answers, it stops.
  await user.removeObject(session.id);
  expect(second.questions[1]!.signal.aborted).toBeTrue();
  expect(second.closed()).toBe(1);
});

test("the oldest messages are forgotten when there are too many", async () => {
  const program: HarnessProgram = {
    open: () => ({ ask: async ({ text, answer }) => answer.text(text.startsWith("long") ? "x".repeat(150_000) : "ok") }),
  };
  const { start } = await setUp({ program });
  const session = await start();
  const ask = async (text: string) => {
    await session.calls.send({ text });
    await until(async () => (await messagesOf(session)).at(-2) === `user ${text}` && (await session.outs.state.get()) === "idle");
  };
  for (let i = 0; i < 105; i++) await ask(`${i}`);
  let messages = await messagesOf(session);
  expect(messages).toHaveLength(200);
  expect(messages[0]).toBe("user 5");
  expect(messages.at(-2)).toBe("user 104");
  for (const text of ["long 1", "long 2", "long 3", "long 4"]) await ask(text);
  messages = await messagesOf(session);
  expect(messages.join("").length).toBeLessThan(600_000);
  expect(messages.at(-2)).toBe("user long 4");
}, 20_000);

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

test("pictures are kept as files, and only a model that can see gets them", async () => {
  const folder = mkdtempSync(join(tmpdir(), "mixion-pictures-"));
  closing.push({ close: () => rmSync(folder, { recursive: true, force: true }) });
  const { program, questions, ends } = manual();
  const { agent, start, broker } = await setUp({ program, folder });
  const files = () => readdirSync(folder, { recursive: true }).filter((name) => /\.\w+$/.test(String(name)));
  const session = await start();
  for (const data of ["PHN2Zz48L3N2Zz4=", ""]) await expect(session.calls.send({ text: "?", pictures: [{ data }] })).rejects.toThrow("must be a JPEG");
  await expect(session.calls.send({ text: "?", pictures: Array(5).fill({ data: PNG }) })).rejects.toThrow("At most 4");
  expect(files()).toEqual([]);

  // The first model cannot see.
  await session.calls.send({ text: "", pictures: [{ data: PNG }] });
  await waitFor(session.outs.state, "failed");
  await waitFor(session.outs.problem, "small cannot see pictures. Choose another model for the agent, or ask without them");
  expect(questions).toHaveLength(0);
  await agent.ins.languageModel.set({ provider: "models/server", name: "large" });
  await waitFor(session.outs.outdated, true);
  await session.calls.update();
  await session.calls.retry();
  await until(() => questions.length === 1);
  expect(questions[0]).toMatchObject({ text: "", pictures: [{ type: "image/png", data: PNG }], thinking: "" });

  // One that waits keeps its own, and they are forgotten if it is never asked.
  await session.calls.send({ text: "plain" });
  await session.calls.send({ text: "and this", pictures: [{ data: Buffer.from("GIF89a and more").toString("base64") }] });
  const queued = await session.outs.queuedPictures.get();
  expect(queued).toEqual([[], [expect.stringMatching(/\.gif$/)]]);
  expect(files()).toHaveLength(2);
  await session.calls.stop();
  await until(() => files().length === 1);
  await expect(session.calls.picture({ name: queued[1][0] })).rejects.toThrow("not there");
  const [{ pictures }] = Object.values(await session.outs.messages.get()) as any[];
  expect(await session.calls.picture({ name: pictures[0] })).toEqual({ type: "image/png", data: PNG });
  for (const name of ["../../secret.png", "..\\x.png", "C:/x.png"]) await expect(session.calls.picture({ name })).rejects.toThrow("not there");

  // A level that the model does not have is not used, and the conversation's own counts first.
  await waitFor(session.outs.state, "idle");
  for (const [own, expected] of [["high", "high"], ["low", ""], ["", "off"]] as const) {
    await session.ins.thinking.set(own);
    if (!own) {
      await agent.ins.thinking.set("off");
      await waitFor(session.outs.outdated, true);
      await session.calls.update();
    }
    const count = questions.length;
    await session.calls.send({ text: "Think" });
    await until(() => questions.length === count + 1);
    expect(questions.at(-1)!.thinking).toBe(expected);
    questions.at(-1)!.answer.text("Yes");
    ends.at(-1)!.resolve();
    await waitFor(session.outs.state, "idle");
  }
  expect(questions.at(-1)!.pictureOf(pictures[0])).toEqual({ type: "image/png", data: PNG });

  const user = connect(broker, "remover");
  await user.removeObject(session.id);
  await until(() => files().length === 0);
  expect(existsSync(folder)).toBe(true);
});
