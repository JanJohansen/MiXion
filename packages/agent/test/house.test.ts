// What agents may do with the objects in MiXion.

import { afterEach, describe, expect, test } from "bun:test";
import { Broker, EVERYTHING, type Gate, type Identity, NOTHING, type Permissions, type Session } from "@mixion/core";
import { createHub, type Hub } from "@mixion/sdk";
import { waitFor } from "@mixion/sdk/testing";
import { accessTo, type AgentTool, type Allow, fitValue, House, type Question, type Rules, offerSessions } from "../src";

const closing: { close(): void }[] = [];
afterEach(() => {
  for (const item of closing.splice(0).reverse()) item.close();
});
function connect(broker: Broker, uid: string): Hub {
  const hub = createHub({ broker, uid, onWarning: () => {} });
  closing.push(hub);
  return hub;
}

const lamp = { id: "ha/desk", lineage: ["acme.Lamp@1", "Lamp@1", "Switchable@1"], labels: { room: "office" } };
test.each([
  ["nothing without a rule", {}, "none"],
  ["a rule for everything", { all: { access: "use" } }, "use"],
  ["another type", { a: { select: { type: "DoorLock" }, access: "use" } }, "none"],
  ["a type that it extends", { a: { select: { type: "Switchable" }, access: "read" } }, "read"],
  ["more about the type", { all: { access: "use" }, a: { select: { type: "Lamp" }, access: "ask" } }, "ask"],
  ["more about the type gives more", { all: { access: "read" }, a: { select: { type: "acme.*" }, access: "use" } }, "use"],
  ["labels say more than a type", { a: { select: { type: "Lamp" }, access: "use" }, b: { select: { type: "Lamp", labels: { room: "office" } }, access: "none" } }, "none"],
  ["another room", { b: { select: { labels: { room: "hall" } }, access: "use" } }, "none"],
  ["one object", { a: { select: { type: "Lamp", labels: { room: "office" } }, access: "none" }, b: { select: { object: "ha/desk" }, access: "use" } }, "use"],
  ["the strictest of two equal", { a: { select: { type: "Lamp" }, access: "use" }, b: { select: { type: "Switchable" }, access: "ask" } }, "ask"],
] as [string, Rules, string][])("%s", (_, rules, access) => {
  expect(accessTo(lamp, rules)).toBe(access as never);
});

describe("values from a model", () => {
  test.each([
    [{ type: "boolean" }, "True", true],
    [{ type: "boolean" }, "off", false],
    [{ type: "number", max: 30 }, "21.5", 21.5],
    [{ type: "string" }, 12, "12"],
    [{ type: "string" }, "true", "true"],
    [{ type: "enum", options: ["Heat", "off"] }, "heat", "Heat"],
    [{ type: "time" }, "2026-12-14T10:00:00Z", Date.UTC(2026, 11, 14, 10)],
    [{ type: "list", items: { type: "integer" } }, "[1, 2]", [1, 2]],
    [{ type: "any" }, "text", "text"],
    [{ type: "struct", fields: { on: { type: "boolean" } } }, { on: "false" }, { on: false }],
    [{ type: "map", items: { type: "number" } }, { a: "1", b: 2 }, { a: 1, b: 2 }],
  ] as const)("%j: %j becomes %j", (type, given, wanted) => {
    expect(fitValue(type as never, given)).toEqual(wanted as never);
  });
  test.each([
    [{ type: "boolean" }, "maybe"],
    [{ type: "boolean" }, 1],
    [{ type: "number", max: 30 }, "99"],
    [{ type: "integer" }, "many"],
  ] as const)("%j refuses %j, and tells what fits", (type, given) => {
    expect(() => fitValue(type as never, given)).toThrow(`Use a value that fits`);
  });
});

async function furnish(broker = new Broker({ onWarning: () => {} })) {
  const devices = connect(broker, "ha");
  const desk = await devices.share("Lamp@1", { key: "desk", name: "Desk lamp", labels: { room: "office" } });
  desk.ins.on.onChange((on) => desk.outs.on.set(on));
  const hall = await devices.share("Lamp@1", { key: "hall", name: "Hall lamp", description: "Above the stairs", labels: { room: "hall" } });
  const radio = await devices.defineType({
    name: "acme.Radio",
    version: 1,
    outs: { song: "string" },
    calls: { skip: { description: "The next song", args: { count: { type: "integer", default: 1 } }, result: { song: "string" } } },
  });
  const player = await devices.share(radio, { key: "radio", name: "Radio", outs: { song: "One" } });
  player.calls.skip.handle(({ count }: { count: number }) => ({ song: `${count} later` }));
  await devices.share("Agent@1", { key: "agent", name: "Desk agent" });
  await devices.share("Flow@1", { key: "flow", name: "Desk flow" });
  await devices.share("Lamp@1", { key: "node", name: "Desk node", internal: true });
  return { broker, devices, desk, hall };
}
const refuse: Allow = () => Promise.reject(new Error("no"));
async function use(tools: AgentTool[], name: string, args: object, allow: Allow = refuse): Promise<any> {
  const result = await tools.find((tool) => tool.name === `mixion_${name}`)!.run(args as Record<string, unknown>, allow);
  return /^[[{]/.test(result) ? JSON.parse(result) : result;
}

test("an agent finds, reads and changes what its rules allow", async () => {
  const { broker, desk } = await furnish();
  const house = new House(connect(broker, "pi"));
  expect(house.tools({})).toEqual([]);
  expect(house.tools({ all: { access: "read" } }).map(({ name }) => name)).toEqual(["mixion_find", "mixion_read"]);

  const tools = house.tools({ all: { access: "use" }, hall: { select: { object: "ha/hall" }, access: "read" } });
  // Not the agent or the flow, and nothing that belongs to a flow.
  expect((await use(tools, "find", {})).map(({ object }: any) => object)).toEqual(["ha/desk", "ha/hall", "ha/radio"]);
  const [found] = await use(tools, "find", { words: "desk office", type: "Lamp" });
  expect(found).toMatchObject({ object: "ha/desk", name: "Desk lamp", canSet: { on: { type: expect.stringContaining("Whether the object should be on") } } });
  expect(await use(tools, "find", { words: "garage" })).toContain("Nothing was found");
  // By what it measures or what can be set, but only by the whole name of it.
  expect((await use(tools, "find", { words: "Brightness office" })).map(({ object }: any) => object)).toEqual(["ha/desk"]);
  expect((await use(tools, "find", { words: "song" })).map(({ object }: any) => object)).toEqual(["ha/radio"]);
  expect(await use(tools, "find", { words: "bright" })).toContain("Nothing was found");
  // By its own description. An object without one has that of its type.
  expect(await use(tools, "find", { words: "stairs" })).toMatchObject([{ object: "ha/hall", description: "Above the stairs" }]);
  expect((await use(tools, "read", { object: "ha/desk" })).description).toStartWith("A light");

  expect(await use(tools, "set", { object: "ha/desk", name: "on", value: "True" })).toContain("Done");
  await waitFor(desk.outs.on, true);
  expect(await use(tools, "read", { object: "ha/desk" })).toMatchObject({ values: { on: { value: true } } });
  expect(await use(tools, "call", { object: "ha/radio", name: "skip", args: { count: "2" } })).toBe('Done. {"song":"2 later"}');
  expect(tools[2]!.describe({ object: "ha/desk", name: "on", value: true })).toBe("Set Desk lamp: on = true");

  await expect(use(tools, "set", { object: "ha/hall", name: "on", value: true })).rejects.toThrow("only read Hall lamp");
  await expect(use(tools, "set", { object: "ha/desk", name: "colour", value: "red" })).rejects.toThrow("It has: on");
  await expect(use(tools, "call", { object: "ha/radio", name: "stop" })).rejects.toThrow("It has: skip");
  for (const object of ["ha/agent", "ha/flow", "ha/node", "ha/nothing"]) {
    await expect(use(tools, "read", { object })).rejects.toThrow("There is no object");
    await expect(use(tools, "call", { object, name: "deploy" })).rejects.toThrow("There is no object");
  }
});

test("with ask, a person is asked before a change, and not before reading", async () => {
  const { broker, desk } = await furnish();
  const tools = new House(connect(broker, "pi")).tools({ all: { access: "ask" } });
  await use(tools, "read", { object: "ha/desk" });
  await expect(use(tools, "set", { object: "ha/desk", name: "on", value: true })).rejects.toThrow("no");
  expect(desk.ins.on.value).not.toBe(true);
  const asked: object[] = [];
  await use(tools, "set", { object: "ha/desk", name: "on", value: "on" }, async (request) => void asked.push(request));
  expect(asked).toEqual([{ title: "Set Desk lamp: on = true?", text: "ha/desk", kind: "object ha/desk", needsSystem: false }]);
  await waitFor(desk.outs.on, true);
});

test("flows are tools with their own name, if the rules let the agent use them", async () => {
  const { broker, devices } = await furnish();
  const house = new House(connect(broker, "pi"));
  await house.ready();
  const flows = connect(broker, "flow");
  const add = async (key: string, ins: object) => {
    const tool = await flows.share("Tool@1", { key, name: key, internal: true, ins } as never);
    tool.calls.use.handle(({ text }) => {
      // It can be over before the one who uses it knows the id.
      tool.events.finished.emit(text === "bad" ? { use: text, error: "The flow failed" } : { use: text, text: `${text} done` });
      return { use: text };
    });
    return tool;
  };
  const good = await add("night.tool", { name: "Sig godnat!", description: "Turns everything off" });
  await add("other.tool", { name: "sig godnat" });
  const named = (rules: Rules) => house.tools(rules).filter(({ name }) => name.startsWith("flow_"));
  await until(() => named({ all: { access: "use" } })[0]?.description === "Turns everything off");
  const tools = named({ all: { access: "use" } });
  expect(tools.map(({ name, description }) => [name, description])).toEqual([
    ["flow_sig_godnat", "Turns everything off"],
    ["flow_sig_godnat_2", 'Run the flow "sig godnat".'],
  ]);
  expect(tools[0]!.describe({ text: "now" })).toBe('Use Sig godnat!: "now"');
  expect(await tools[0]!.run({ text: "now" }, refuse)).toBe("now done");
  await expect(tools[0]!.run({ text: "bad" }, refuse)).rejects.toThrow("The flow failed");

  // To read is not enough, since a flow can do anything. It cannot be used in another way either.
  expect(named({ all: { access: "read" } })).toEqual([]);
  expect(named({ all: { access: "use" }, tools: { select: { type: "Tool" }, access: "none" } })).toEqual([]);
  expect(named({ all: { access: "read" }, one: { select: { object: good.id }, access: "use" } })).toHaveLength(1);
  await expect(use(house.tools({ all: { access: "use" } }), "call", { object: good.id, name: "use" })).rejects.toThrow("There is no object");
  const [asking] = named({ all: { access: "ask" } });
  await expect(asking!.run({ text: "now" }, refuse)).rejects.toThrow("no");

  // A flow that is stopped takes its tools with it, also from somebody who waits.
  good.calls.use.handle(() => ({ use: "never" }));
  const waiting = tools[0]!.run({ text: "now" }, refuse);
  waiting.catch(() => {});
  await Bun.sleep(50);
  flows.close();
  await expect(waiting).rejects.toThrow("The flow was stopped");
  await until(() => named({ all: { access: "use" } }).length === 0);
  expect(devices.status).toBe("online");
});

// --- In a session ---

async function until(condition: () => unknown | Promise<unknown>): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (await condition()) return;
    await Bun.sleep(10);
  }
  throw new Error(`Did not happen in time: ${condition}`);
}

/** A harness that does what the test says, and people with different permissions. */
async function setUp(act: (question: Question) => Promise<void>, { usesTools = true, ins = {} } = {}) {
  const may: Record<string, Partial<Permissions>> = { child: { read: ["*"], use: ["*"] }, flow: { read: ["*"], use: ["*"] }, guest: { read: ["Session", "Lamp"], use: ["Session"] } };
  /** Agents with permissions of their own. */
  const own: Record<string, Partial<Permissions>> = {};
  const gate = {
    isAgent: (id: string) => Object.hasOwn(own, id),
    permissionsOf: ({ client, agent }: Identity) => (agent ? { ...NOTHING, ...own[agent] } : may[client] ? { ...NOTHING, ...may[client] } : EVERYTHING),
    ask: () => "denied",
    enter: (session: Session) => session.admit({ client: session.uid }),
    leave: () => {},
  } as unknown as Gate;
  const { broker } = await furnish(new Broker({ onWarning: () => {}, gate }));
  const models = connect(broker, "models");
  const provider = await models.share("ModelProvider@1", { key: "server", outs: { url: "http://x/v1", models: { small: { name: "Small" } } } });
  provider.calls.prepare.handle(() => ({ isReady: true }));
  const owner = connect(broker, "owner");
  const agent = await owner.share("Agent@1", { key: "agent", name: "Helper", ins: { languageModel: { provider: "models/server" }, ...ins } });
  const harness = connect(broker, "pi");
  const forgotten: string[] = [];
  const program = { open: () => ({ ask: act }), forget: (key: string) => void forgotten.push(key) };
  await offerSessions(harness, { name: "Test", type: "test.Session", program, usesTools, saveMs: 20 });
  const user = connect(broker, "user");
  const session = (await user.create("test.Session@1", { ins: { agent: "owner/agent" } })) as any;
  const child = connect(broker, "child").object(session.id, "Session@1");
  return { broker, agent, user, session, child, forgotten, harness, own };
}
const told = async (session: any) => {
  const uses = await session.outs.uses.get();
  return Object.entries((await session.outs.messages.get()) ?? {}).map(([id, { role, text }]: any) =>
    [role, text, uses[id] && `(${uses[id].state}: ${uses[id].output})`].filter(Boolean).join(" "),
  );
};

test("uses of tools are shown among the messages", async () => {
  const { session } = await setUp(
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
  await session.calls.send({ text: "Light, please" });
  await waitFor(session.outs.answer, "It is on.");
  expect(await told(session)).toEqual([
    "user Light, please",
    "assistant I will turn it on.",
    "tool Set Desk lamp: on = true (done: Done. Desk lamp was told: on = true)",
    "tool bash (failed: not found)",
    "tool slow (failed: It was stopped)",
    "assistant It is on.",
  ]);
  // They go with the messages that they belong to.
  await session.calls.retry();
  await until(async () => Object.keys((await session.outs.uses.get()) ?? {}).length === 3 && (await session.outs.state.get()) === "idle");
  expect(await told(session)).toHaveLength(6);
});

test("a person is asked, and only those who may can let it use the machine", async () => {
  const results: string[] = [];
  const { session, child } = await setUp(async ({ text, answer, allow, request }) => {
    if (text === "name") return answer.text(await request({ title: "Which name?" }));
    const about = { title: "Run dir?", text: "dir", kind: "bash", needsSystem: true };
    results.push(await allow(about).then(() => "yes", (error) => error.message));
    answer.text("ok");
  });
  const first = async () => {
    await waitFor(session.outs.state, "waiting");
    return Object.entries((await session.outs.requests.get()) as Record<string, any>)[0]!;
  };
  await child.calls.send({ text: "go" });
  const [id, request] = await first();
  expect(request).toMatchObject({ title: "Run dir?", options: ["Yes", "Always in this session", "No"], needsSystem: true });
  await expect(child.calls.reply({ request: id, answer: "Yes" })).rejects.toThrow("permission `system`");
  await expect(session.calls.reply({ request: id, answer: "Perhaps" })).rejects.toThrow("must be one of");
  await session.calls.reply({ request: id, answer: "" });
  await waitFor(session.outs.state, "idle");
  expect(results).toEqual([expect.stringContaining("A person said no")]);
  expect(await session.outs.requests.get()).toEqual({});

  await session.calls.send({ text: "go" });
  await session.calls.reply({ request: (await first())[0], answer: "Always in this session" });
  await waitFor(session.outs.state, "idle");
  await session.calls.send({ text: "go" }); // Nobody is asked now.
  await until(() => results.length === 3);
  expect(results.slice(1)).toEqual(["yes", "yes"]);

  // Anybody may answer what is not about the machine, and it can be stopped while it waits.
  await session.calls.send({ text: "name" });
  await child.calls.reply({ request: (await first())[0], answer: "Ada" });
  await waitFor(session.outs.answer, "Ada");
  await session.calls.send({ text: "name" });
  await first();
  await session.calls.stop();
  await waitFor(session.outs.state, "idle");
  expect(await session.outs.requests.get()).toEqual({});
});

test("some things are asked about each time, and only those who may write code can save it", async () => {
  const results: unknown[] = [];
  const code = { kind: "function" as const, name: "Double", ins: {}, outs: {}, events: {}, calls: {}, code: "return {};" };
  const { session, child } = await setUp(async ({ text, answer, allow }) => {
    const about = { title: `${text}?`, text, kind: "flow", needsSystem: false, isOnce: true, ...(text === "save" && { code }) };
    results.push(await allow(about).catch((error) => error.message));
    answer.text("ok");
  });
  const asked = async (text: string) => {
    await session.calls.send({ text });
    await waitFor(session.outs.state, "waiting");
    return Object.entries((await session.outs.requests.get()) as Record<string, any>)[0]!;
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
  await session.calls.reply({ request, answer: "function.Double@1" });
  await until(() => results.length === 3);
  await child.calls.reply({ request: (await asked("save"))[0], answer: "" });
  await until(() => results.length === 4);
  expect(results).toEqual(["Yes", "Yes", "function.Double@1", expect.stringContaining("A person said no")]);
});

test("an agent that does not ask is only for those who may let it", async () => {
  const seen: string[] = [];
  const { session, child, agent } = await setUp(async ({ answer, access }) => {
    seen.push(access.ownTools);
    answer.text("ok");
  });
  await child.calls.send({ text: "one" });
  await until(() => seen.length === 1);
  agent.outs.isTrusted.set(true);
  await waitFor(session.outs.state, "idle");
  await session.calls.send({ text: "two" });
  await until(() => seen.length === 2);
  await waitFor(session.outs.state, "idle");
  await expect(child.calls.send({ text: "three" })).rejects.toThrow("only those with the permission `system`");
  await expect(child.calls.retry()).rejects.toThrow("only those with the permission `system`");
  // What is taken away counts from the next question, and an agent that is gone may do nothing.
  await agent.remove();
  await session.calls.send({ text: "four" });
  await until(() => seen.length === 3);
  expect(seen).toEqual(["ask", "on", "off"]);
});

test("a harness without tools does not pretend, and what was saved is forgotten with the session", async () => {
  const { session, user, forgotten } = await setUp(async () => {}, { usesTools: false, ins: { accessRules: { all: { access: "read" } } } });
  await session.calls.send({ text: "Light" });
  await waitFor(session.outs.problem, "Helper may use objects in MiXion, but the harness of this session cannot. Start a new session");
  await user.removeObject(session.id);
  expect(forgotten).toEqual([]);
  await Bun.sleep(2200);
  expect(forgotten).toEqual([session.id.slice("pi/".length)]);
});

test("an agent gets the skills that were chosen for it, and people see which are missing", async () => {
  const asked: Question[] = [];
  const act = async (question: Question) => (asked.push(question), question.answer.text("ok"));
  const { broker, agent, session } = await setUp(act);
  const owner = connect(broker, "files");
  await owner.share("Skill@1", { key: "tea", name: "tea", outs: { folder: "/skills/tea" } });
  await owner.share("Skill@1", { key: "bad", name: "bad", outs: { folder: "/skills/bad", error: "It has no description" } });
  agent.ins.skills.set(["files/tea", "files/bad", "files/gone", "files/tea"]);
  await session.calls.send({ text: "Tea?" });
  await waitFor(session.outs.answer, "ok");
  expect(asked[0]!.access.skills).toEqual([{ name: "tea", folder: "/skills/tea" }]);
  expect(await told(session)).toEqual([
    "user Tea?",
    "tool Read the skill bad (failed: It has no description)",
    "tool Read the skill files/gone (failed: It is not there any more)",
    "assistant ok",
  ]);
});

test("a harness without tools does not pretend that it has skills", async () => {
  const { broker, agent, session } = await setUp(async () => {}, { usesTools: false });
  await connect(broker, "files").share("Skill@1", { key: "tea", name: "tea", outs: { folder: "/skills/tea" } });
  agent.ins.skills.set(["files/tea"]);
  await session.calls.send({ text: "Tea?" });
  await waitFor(session.outs.state, "failed");
  expect(await session.outs.problem.get()).toContain("may use skills");
});

// --- For whoever asks ---

/** What the agent was told when it tried to do this. */
const trial = (results: string[], name: string, args: Record<string, unknown>) => async ({ access, allow, answer }: Question) => {
  const tool = access.tools.find((tool) => tool.name === name)!;
  results.push(await tool.run(args, allow).catch((error) => error.message));
  answer.text("ok");
};
const USE = { ins: { accessRules: { all: { access: "use" } } } };

test("an agent can change a dashboard for somebody who may, after asking, and for nobody else", async () => {
  const results: string[] = [];
  const args = { object: "boards/hall", name: "content", value: { look: "free" } };
  const { broker, session, child } = await setUp(trial(results, "mixion_set", args), USE);
  const board = await connect(broker, "boards").share("Dashboard@1", { key: "hall", name: "Hall" });
  await child.calls.send({ text: "Change it" });
  await until(() => results.length === 1);
  expect(results[0]).toContain("may not change what is in Hall");

  for (const [answer, told] of [["No", "A person said no"], ["Yes", "Done. Hall was told"]] as const) {
    await session.calls.send({ text: "Change it" });
    await waitFor(session.outs.state, "waiting");
    const [[request]] = Object.entries((await session.outs.requests.get())!) as [[string, unknown]];
    await session.calls.reply({ request, answer });
    await waitFor(session.outs.state, "idle");
    expect(results.at(-1)).toContain(told);
    expect((board.ins.content.value as any)?.look === "free").toBe(answer === "Yes");
  }
});

test("each question has its own asker, also in the same session", async () => {
  const results: string[] = [];
  const args = { object: "ha/desk", name: "on", value: true };
  const { broker, session } = await setUp(trial(results, "mixion_set", args), USE);
  // They may talk with the agent, and see the lamp.
  const guest = connect(broker, "guest").object(session.id, "Session@1");
  await guest.calls.send({ text: "Light" });
  await session.calls.send({ text: "Light" });
  await until(() => results.length === 2);
  expect(results).toEqual([expect.stringContaining("may not use Desk lamp"), expect.stringContaining("Done. Desk lamp")]);
});

test("an agent with permissions of its own has those, whoever asks", async () => {
  const results: string[] = [];
  const { broker, session, own } = await setUp(trial(results, "mixion_set", { object: "ha/desk", name: "on", value: true }), USE);
  const guest = connect(broker, "guest").object(session.id, "Session@1");
  own["owner/agent"] = { read: ["*"], use: ["Lamp"] };
  await guest.calls.send({ text: "Light" });
  await until(() => results.length === 1);
  own["owner/agent"] = { read: ["*"] };
  await session.calls.send({ text: "Light" });
  await until(() => results.length === 2);
  expect(results).toEqual([expect.stringContaining("Done. Desk lamp"), expect.stringContaining("may not use Desk lamp")]);
});

test("an agent does not tell about what the one who asks may not see", async () => {
  const results: string[] = [];
  const { broker, session } = await setUp(trial(results, "mixion_find", { words: "radio" }), USE);
  await connect(broker, "guest").object(session.id, "Session@1").calls.send({ text: "What is playing?" });
  await until(() => results.length === 1);
  await session.calls.send({ text: "What is playing?" });
  await until(() => results.length === 2);
  expect(results[0]).toContain("Nothing was found");
  expect(results[1]).toContain("ha/radio");
});

test("after a restart nobody is behind a question that waited, so it must be asked again", async () => {
  const program = { open: () => ({ ask: () => new Promise<void>(() => {}) }) };
  const { broker, session, harness } = await setUp(() => new Promise(() => {}), USE);
  for (const text of ["one", "two"]) await session.calls.send({ text });
  await waitFor(session.outs.state, "working");
  harness.close();
  await offerSessions(connect(broker, "pi"), { name: "Test", type: "test.Session", program, usesTools: true, saveMs: 20 });
  await waitFor(session.outs.state, "failed");
  await session.calls.send({ text: "three" });
  await until(async () => String(await session.outs.problem.get()).includes("only acts for somebody who asks"));
  await session.calls.retry();
  await waitFor(session.outs.state, "working");
});
