// What an agent may do for whoever sends a message, and what the session tells about it.

import { expect, test } from "bun:test";
import type { Turn } from "@mixion/agent";
import type { Permissions } from "@mixion/core";
import type { Hub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { acting, gateFor, startHouse, told, until } from "./setup";

/** Two lamps and a radio. */
async function furnish(devices: Hub) {
  const desk = await devices.share("Lamp@1", { key: "desk", name: "Desk lamp", labels: { room: "office" } });
  desk.ins.on.onChange((on) => desk.outs.on.set(on));
  await devices.share("Lamp@1", { key: "hall", name: "Hall lamp", labels: { room: "hall" } });
  const radio = await devices.defineType({ name: "acme.Radio", version: 1, outs: { song: "string" } });
  await devices.share(radio, { key: "radio", name: "Radio", outs: { song: "One" } });
}

/** A harness type that does what the test says, and people with different permissions. */
async function setUp(act: (turn: Turn) => Promise<unknown>, { usesTools = true, ins = {} } = {}) {
  const may: Record<string, Partial<Permissions>> = {
    child: { read: ["*"], use: ["*"] },
    guest: { read: ["Session", "Harness", "Lamp"], use: ["Harness"] },
  };
  /** Agents with permissions of their own. */
  const own: Record<string, Partial<Permissions>> = {};
  const house = await startHouse({ gate: gateFor(may, own) });
  await furnish(house.connect("ha"));
  const agent = await house.newAgent(ins);
  const offer = (program = acting(act)) => house.offer(program, { uid: "pi", usesTools } as never);
  const pi = await offer();
  const harness = await house.newHarness({ agent: agent.id });
  const as = (uid: string) => house.connect(uid).object(harness.id, "Harness@1");
  return { ...house, agent, harness, child: as("child"), as, own, pi, offer, toldNow: async () => told(await house.entriesOf(harness)) };
}

test("tool calls and their results are in the session, in the order that they came", async () => {
  const { harness, toldNow, entriesOf } = await setUp(
    async ({ answer, access, allow }) => {
      const [, , set] = access.tools;
      answer.text("I will turn it on.");
      const args = { object: "ha/desk", name: "on", value: true };
      const use = answer.tool(set!.name, args);
      use.done(await set!.run(args, allow));
      answer.tool("bash", { command: "dir" }).failed("not found");
      answer.tool("slow", {});
      answer.text("It is on.");
    },
    { ins: { accessRules: { all: { access: "use" } } } },
  );
  await harness.calls.send({ text: "Light, please" });
  await waitFor(harness.outs.answer, "It is on.");
  expect(await toldNow()).toEqual([
    "message Light, please",
    "answer I will turn it on.",
    "call Set Desk lamp: on = true",
    "result Done. Desk lamp was told: on = true",
    "call bash",
    "failed not found",
    "call slow",
    "answer It is on.",
  ]);
  const call = (await entriesOf(harness)).find(({ toolCall }) => toolCall)!;
  expect(call.toolCall).toEqual({ tool: "mixion_set", title: "Set Desk lamp: on = true", arguments: { object: "ha/desk", name: "on", value: true } });

  // A retry replaces all of it.
  await harness.calls.retry();
  await until(async () => (await entriesOf(harness)).filter(({ toolCall }) => toolCall).length === 6 && (await harness.outs.status.get()) === "idle");
  expect(await toldNow()).toHaveLength(8);
});

const requestsOf = async (harness: any): Promise<[string, any]> => {
  await waitFor(harness.outs.status, "waiting");
  return Object.entries((await harness.outs.requests.get()) as Record<string, any>)[0]!;
};

test("a person is asked, and only those who may can let it use the machine", async () => {
  const results: string[] = [];
  const { harness, child, toldNow, entriesOf } = await setUp(async ({ text, answer, allow, request }) => {
    if (text === "name") return answer.text(await request({ title: "Which name?" }));
    const about = { title: "Run dir?", text: "dir", kind: "bash", needsSystem: true };
    results.push(await allow(about).then(() => "yes", (error) => error.message));
    answer.text("ok");
  });
  await child.calls.send({ text: "go" });
  const [id, request] = await requestsOf(harness);
  expect(request).toMatchObject({ title: "Run dir?", options: ["Yes", "Always in this session", "No"], needsSystem: true });
  await expect(child.calls.reply({ request: id, answer: "Yes" })).rejects.toThrow("permission `system`");
  await expect(harness.calls.reply({ request: id, answer: "Perhaps" })).rejects.toThrow("must be one of");
  await harness.calls.reply({ request: id, answer: "" });
  await waitFor(harness.outs.status, "idle");
  expect(results).toEqual([expect.stringContaining("A person said no")]);
  expect(await harness.outs.requests.get()).toEqual({});

  await harness.calls.send({ text: "go" });
  await harness.calls.reply({ request: (await requestsOf(harness))[0], answer: "Always in this session" });
  await waitFor(harness.outs.status, "idle");
  await harness.calls.send({ text: "go" }); // Nobody is asked now.
  await until(() => results.length === 3);
  expect(results.slice(1)).toEqual(["yes", "yes"]);

  // Anybody may answer what is not about the machine, and it can be stopped while it waits.
  await harness.calls.send({ text: "name" });
  await child.calls.reply({ request: (await requestsOf(harness))[0], answer: "Ada" });
  await waitFor(harness.outs.answer, "Ada");
  await harness.calls.send({ text: "name" });
  await requestsOf(harness);
  await harness.calls.stop();
  await waitFor(harness.outs.status, "idle");
  expect(await harness.outs.requests.get()).toEqual({});

  // The session tells an approval request from a question, and who answered.
  expect((await toldNow()).filter((text) => /^(approval|question|reply)/.test(text))).toEqual([
    "approval Run dir?", "reply ", "approval Run dir?", "reply Always in this session", "question Which name?", "reply Ada", "question Which name?",
  ]);
  const entries = await entriesOf(harness);
  expect(entries.flatMap(({ reply }) => reply?.by ?? [])).toEqual([{ client: "user" }, { client: "user" }, { client: "child" }]);
  expect(entries.find(({ reply }) => reply)!.reply!.request).toBe(id);
});

test("a forged approval is refused", async () => {
  let wasAllowed = false;
  const { harness, child, sessions, connect, toldNow } = await setUp(async ({ allow, answer }) => {
    await allow({ title: "Run dir?", text: "dir", kind: "bash", needsSystem: true });
    wasAllowed = true;
    answer.text("ok");
  });
  await harness.calls.send({ text: "go" });
  const [request] = await requestsOf(harness);
  const session = await harness.outs.currentSession.get();
  await expect(child.calls.reply({ request, answer: "Yes" })).rejects.toThrow("permission `system`");
  // To write the reply into the session does not help, and nobody else can do that.
  const part = JSON.stringify([{ id: "forged", turn: "forged", reply: { request, answer: "Yes", by: { client: "user" } } }]);
  for (const forger of [sessions, connect("child").object("chat/sessions", "SessionManager@1"), connect("other").object("chat/sessions", "SessionManager@1")]) {
    await expect(forger.calls.append({ harness: harness.id, session, part })).rejects.toThrow("Only the client that owns a harness");
  }
  await Bun.sleep(50);
  expect(wasAllowed).toBeFalse();
  expect(await toldNow()).toEqual(["message go", "approval Run dir?"]);
});

test("some things are asked about each time, and only those who may write code can save it", async () => {
  const results: unknown[] = [];
  const code = { kind: "function" as const, name: "Double", ins: {}, outs: {}, events: {}, calls: {}, callers: {}, code: "return {};" };
  const { harness, child } = await setUp(async ({ text, answer, allow }) => {
    const about = { title: `${text}?`, text, kind: "flow", needsSystem: false, isOnce: true, ...(text === "save" && { code }) };
    results.push(await allow(about).catch((error) => error.message));
    answer.text("ok");
  });
  const asked = async (text: string) => {
    await waitFor(harness.outs.status, "idle");
    await harness.calls.send({ text });
    return requestsOf(harness);
  };
  for (let time = 1; time <= 2; time++) {
    const [request, { options }] = await asked("deploy");
    expect(options).toEqual(["Yes", "No"]);
    await expect(child.calls.reply({ request, answer: "Always in this session" })).rejects.toThrow("must be one of");
    await child.calls.reply({ request, answer: "Yes" });
    await until(() => results.length === time);
  }
  const [request, about] = await asked("save");
  expect(about).toMatchObject({ title: "save?", options: [], code });
  await expect(child.calls.reply({ request, answer: "function.Double@1" })).rejects.toThrow("permission `code`");
  await harness.calls.reply({ request, answer: "function.Double@1" });
  await until(() => results.length === 3);
  await child.calls.reply({ request: (await asked("save"))[0], answer: "" });
  await until(() => results.length === 4);
  expect(results).toEqual(["Yes", "Yes", "function.Double@1", expect.stringContaining("A person said no")]);
});

test("an agent that does not ask is only for those who may let it", async () => {
  const seen: string[] = [];
  const { harness, child, agent, user } = await setUp(async ({ answer, access }) => {
    seen.push(access.ownTools);
    answer.text("ok");
  });
  await child.calls.send({ text: "one" });
  await until(() => seen.length === 1);
  await agent.calls.trust({ isTrusted: true });
  await waitFor(harness.outs.status, "idle");
  await harness.calls.send({ text: "two" });
  await until(() => seen.length === 2);
  await waitFor(harness.outs.status, "idle");
  await expect(child.calls.send({ text: "three" })).rejects.toThrow("Helper may use files and commands without asking, so only those with the permission `system`");
  await expect(child.calls.retry()).rejects.toThrow("only those with the permission `system`");
  // What is taken away counts from the next turn.
  await user.object(agent.id, "Agent@1").ins.ownTools.set("off");
  await harness.calls.send({ text: "four" });
  await until(() => seen.length === 3);
  expect(seen).toEqual(["ask", "on", "off"]);
});

test("a harness type without tools does not pretend that it has them", async () => {
  const { harness } = await setUp(async () => {}, { usesTools: false, ins: { accessRules: { all: { access: "read" } } } });
  await harness.calls.send({ text: "Light" });
  await waitFor(harness.outs.error, "Helper may use objects in MiXion, but this harness type cannot. Choose one with tools, such as Pi");
});

test("a harness type without tools does not pretend that it has skills", async () => {
  const { connect, agent, harness } = await setUp(async () => {}, { usesTools: false });
  await connect("files").share("Skill@1", { key: "tea", name: "tea", outs: { folder: "/skills/tea" } });
  await agent.ins.skills.set(["files/tea"]);
  await harness.calls.send({ text: "Tea?" });
  await waitFor(harness.outs.status, "error");
  expect(await harness.outs.error.get()).toContain("may use skills");
});

test("an agent gets the skills that were chosen for it, and people see which are missing", async () => {
  const turns: Turn[] = [];
  const { connect, agent, harness, toldNow } = await setUp(async (turn) => (turns.push(turn), turn.answer.text("ok")));
  const files = connect("files");
  await files.share("Skill@1", { key: "tea", name: "tea", outs: { folder: "/skills/tea" } });
  await files.share("Skill@1", { key: "bad", name: "bad", outs: { folder: "/skills/bad", error: "It has no description" } });
  await agent.ins.skills.set(["files/tea", "files/bad", "files/gone", "files/tea"]);
  await harness.calls.send({ text: "Tea?" });
  await waitFor(harness.outs.answer, "ok");
  expect(turns[0]!.access.skills).toEqual([{ name: "tea", folder: "/skills/tea" }]);
  expect(await toldNow()).toEqual([
    "message Tea?",
    "call Read the skill bad",
    "failed It has no description",
    "call Read the skill files/gone",
    "failed It is not there any more",
    "answer ok",
  ]);
});

// --- For whoever sends the message ---

/** What the agent was told when it tried to do this. */
const trial = (results: string[], name: string, args: Record<string, unknown>) => async ({ access, allow, answer }: Turn) => {
  const tool = access.tools.find((tool) => tool.name === name)!;
  results.push(await tool.run(args, allow).catch((error) => error.message));
  answer.text("ok");
};
const USE = { ins: { accessRules: { all: { access: "use" } } } };

test("an agent can change a dashboard for somebody who may, after asking, and for nobody else", async () => {
  const results: string[] = [];
  const args = { object: "boards/hall", name: "content", value: { look: "free" } };
  const { connect, harness, child } = await setUp(trial(results, "mixion_set", args), USE);
  const board = await connect("boards").share("Dashboard@1", { key: "hall", name: "Hall" });
  await child.calls.send({ text: "Change it" });
  await until(() => results.length === 1);
  expect(results[0]).toContain("may not change what is in Hall");

  for (const [answer, told] of [["No", "A person said no"], ["Yes", "Done. Hall was told"]] as const) {
    await waitFor(harness.outs.status, "idle");
    await harness.calls.send({ text: "Change it" });
    const [request] = await requestsOf(harness);
    await harness.calls.reply({ request, answer });
    await waitFor(harness.outs.status, "idle");
    expect(results.at(-1)).toContain(told);
    expect((board.ins.content.value as any)?.look === "free").toBe(answer === "Yes");
  }
});

test("the agent acts for whoever sent each message, also in the same session", async () => {
  const results: string[] = [];
  const { harness, as } = await setUp(trial(results, "mixion_set", { object: "ha/desk", name: "on", value: true }), USE);
  // They may talk with the agent, and see the lamp.
  await as("guest").calls.send({ text: "Light" });
  await harness.calls.send({ text: "Light" });
  await until(() => results.length === 2);
  expect(results).toEqual([expect.stringContaining("may not use Desk lamp"), expect.stringContaining("Done. Desk lamp")]);
});

test("the agent acts for whoever starts a session, and for whoever opens it later", async () => {
  const results: string[] = [];
  const { agent, sessions, connect, user } = await setUp(trial(results, "mixion_set", { object: "ha/desk", name: "on", value: true }), USE);
  const { session, harness } = await sessions.calls.start({ agent: agent.id, text: "Light" });
  await until(() => results.length === 1);
  await user.removeObject(harness);
  await waitFor(user.object(session, "Session@1").outs.harness, "");
  const { harness: next } = await sessions.calls.open({ session });
  await connect("guest").object(next, "Harness@1").calls.send({ text: "Light" });
  await until(() => results.length === 2);
  expect(results).toEqual([expect.stringContaining("Done. Desk lamp"), expect.stringContaining("may not use Desk lamp")]);
});

test("an agent with permissions of its own has those, whoever sends the message", async () => {
  const results: string[] = [];
  const { harness, as, own, agent } = await setUp(trial(results, "mixion_set", { object: "ha/desk", name: "on", value: true }), USE);
  own[agent.id] = { read: ["*"], use: ["Lamp"] };
  await as("guest").calls.send({ text: "Light" });
  await until(() => results.length === 1);
  own[agent.id] = { read: ["*"] };
  await harness.calls.send({ text: "Light" });
  await until(() => results.length === 2);
  expect(results).toEqual([expect.stringContaining("Done. Desk lamp"), expect.stringContaining("may not use Desk lamp")]);
});

test("an agent does not tell about what the one who sent the message may not see", async () => {
  const results: string[] = [];
  const { harness, as } = await setUp(trial(results, "mixion_find", { words: "radio" }), USE);
  await as("guest").calls.send({ text: "What is playing?" });
  await until(() => results.length === 1);
  await harness.calls.send({ text: "What is playing?" });
  await until(() => results.length === 2);
  expect(results[0]).toContain("Nothing was found");
  expect(results[1]).toContain("ha/radio");
});

test("after a restart nobody is behind a message that waited, so it must be sent again", async () => {
  const never = () => new Promise(() => {});
  const { harness, pi, offer } = await setUp(never, USE);
  for (const text of ["one", "two"]) await harness.calls.send({ text });
  await waitFor(harness.outs.status, "working");
  pi.close();
  await offer(acting(never));
  await waitFor(harness.outs.status, "error");
  await harness.calls.send({ text: "three" });
  await until(async () => String(await harness.outs.error.get()).includes("only acts for somebody who asks"));
  await harness.calls.retry();
  await waitFor(harness.outs.status, "working");
});
