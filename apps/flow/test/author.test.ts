// Flows that an agent makes, with the real flow server (DESIGN 11.10).

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { type AgentTool, type Allow, House, type Rules } from "@mixion/agent";
import { waitFor } from "@mixion/sdk/testing";
import { isSameNode, sizeOf } from "../shared/layout";
import { cleanUp, Setup, until } from "./helpers";

afterEach(cleanUp);

const EVERYTHING: Rules = { all: { access: "use" } };
type Request = Parameters<Allow>[0];

/** A home with the devices of the examples, and an agent that may use all of them but the lock. */
async function start(rules: Rules = EVERYTHING) {
  const setup = await Setup.start();
  const home = setup.connect("home");
  const motionType = await home.defineType({ name: "acme.Motion", version: 1, description: "Notices movement", outs: { motion: "boolean" } });
  const buttonType = await home.defineType({ name: "acme.Button", version: 1, events: { pressed: {} } });
  const lockType = await home.defineType({ name: "acme.Lock", version: 1, ins: { locked: "boolean" }, outs: { locked: "boolean" } });
  const motion: any = await home.share(motionType, { key: "hall-motion", name: "Motion in the hall", labels: { room: "Hall" } });
  await home.share(buttonType, { key: "button", name: "Button" });
  await home.share("TemperatureSensor@1", { key: "bedroom", name: "Bedroom temperature" });
  await home.share(lockType, { key: "door", name: "Front door" });
  const lamps: Record<string, any> = {};
  for (const key of ["hall-lamp", "kitchen-lamp", "fan"]) {
    lamps[key] = await home.share("Lamp@1", { key, name: key.replace("-", " ") });
    lamps[key].ins.on.onChange((on: boolean) => lamps[key].outs.on.set(on));
  }
  const house = new House(setup.connect("pi"));
  const author = house.flowAuthor();
  const asked: Request[] = [];
  const answers: string[] = [];
  const person = { before: async () => {} };
  const allow: Allow = async (request) => {
    asked.push(request);
    await person.before();
    const answer = answers.shift() ?? "Yes";
    if (answer === "No") throw new Error("A person said no");
    return answer;
  };
  const allRules: Rules = { ...rules, lock: { select: { object: "home/door" }, access: "none" } };
  const use = async (name: string, args: Record<string, unknown> = {}, given = allRules): Promise<any> => {
    const tool = author.tools(given, "draft").find((tool: AgentTool) => tool.name === `flow_${name}`)!;
    const result = await tool.run(args, allow);
    return /^[[{]/.test(result) ? JSON.parse(result) : result;
  };
  return { setup, motion, lamps, author, asked, answers, person, use };
}

/** The examples that models learn from, by the titles of their sections. */
const skill = await Bun.file(join(import.meta.dir, "../../../packages/agent/skills/make-a-flow/SKILL.md")).text();
const examples = [...skill.matchAll(/```json\r?\n([\s\S]*?)```/g)].map(([, json]) => JSON.parse(json!));
const LIGHT = examples[0];
const CHANGE = examples.find(({ flow }) => flow);

test("only what the agent has been given is there", async () => {
  const { author } = await start();
  const names = (mode: "off" | "read" | "draft") => author.tools(EVERYTHING, mode).map(({ name }) => name);
  expect(names("off")).toEqual([]);
  expect(names("read")).toEqual(["flow_nodes", "flow_read"]);
  expect(names("draft")).toEqual(["flow_nodes", "flow_read", "flow_draft", "flow_deploy", "flow_code"]);
});

test("finds devices and node types, with their ports", async () => {
  const { use } = await start();
  const found = await use("nodes", { words: "motion sensor in the hall" });
  expect(found.devices[0]).toMatchObject({ object: "home/hall-motion", outs: { motion: "boolean" } });
  const { nodeTypes } = await use("nodes", { words: "time of day" });
  expect(nodeTypes[0]).toMatchObject({ create: "time.TimeOfDay@1", name: "Time of day" });
  expect(nodeTypes[0].ins.from).toContain('"22:00" if not set');
  const all = await use("nodes");
  expect(all.nodeTypes.Logic.join("\n")).toContain("logic.And@1");
  // Nothing that could give it more than it has, and not the lock.
  expect(JSON.stringify(all)).not.toMatch(/Flow@1|Agent@1/);
  expect(JSON.stringify(await use("nodes", { words: "front door lock" }))).not.toContain("home/door");
  expect(await use("nodes", { words: "xylophone" })).toContain("Nothing was found");
});

describe("the examples in the skill have no problems", () => {
  test.each(examples.filter(({ nodes, flow }) => nodes && !flow).map((example) => [example.name, example]))("%s", async (_, example) => {
    const { use } = await start();
    expect(await use("draft", example)).toEqual({ flow: expect.any(String), next: expect.stringContaining("no errors") });
  });
  test.each(examples.filter(({ kind }) => kind).map((example) => [example.name, example]))("%s", async (_, example) => {
    const { setup, use, asked, answers } = await start();
    const { description, kind, ...content } = example;
    const functions = setup.user.object("flow/Functions", "Functions@1");
    const { type } = await (kind === "script" ? functions.calls.saveScript(content) : functions.calls.save(content));
    answers.push(type);
    expect(await use("code", example)).toContain(`"create": "${type}"`);
    expect(asked[0]).toMatchObject({ text: description, isOnce: true, code: { kind, ...content } });
  });
});

test("a draft does nothing before a person has seen what is new, and said yes", async () => {
  const { setup, motion, lamps, asked, answers, use } = await start();
  const { flow: id } = await use("draft", LIGHT);
  expect(id).toBe("flow/light-in-the-hall");
  const flow = setup.user.object(id, "Flow@1");
  motion.outs.motion.set(true);
  await Bun.sleep(20);
  expect(lamps["hall-lamp"].ins.on.value).toBeNull();

  answers.push("No");
  await expect(use("deploy", { flow: id })).rejects.toThrow("said no");
  expect(await flow.outs.active.get()).toBeNull();
  expect(asked[0]).toMatchObject({ title: 'Deploy the new flow "Light in the hall"?', isOnce: true });
  expect(asked[0]!.text).toBe(
    [
      "It can change: hall lamp",
      "New:\n  Motion in the hall\n  Off delay with seconds = 120\n  hall lamp\n  Motion in the hall: motion → Off delay: input\n  Off delay: output → hall lamp: on",
    ].join("\n\n"),
  );
  expect(await use("deploy", { flow: id })).toContain("Done");
  await waitFor(lamps["hall-lamp"].ins.on, true);
  expect(await use("deploy", { flow: id })).toBe("It runs like this already.");
  expect(asked.length).toBe(2);
});

test("changes a flow that a person has made, and leaves the rest as it is", async () => {
  const { setup, asked, use } = await start();
  const { name: _, links, ...others } = LIGHT;
  const draft = {
    ...others,
    links: { a: links[0], b: links[1], c: { from: "motion.motion", to: "door.locked" } },
    nodes: { ...others.nodes, door: { object: "home/door" } },
    layout: { motion: [500, 70], wait: [10, 10], lamp: [900, 300], door: [900, 600] },
  };
  const flow = await setup.newFlow("light-in-the-hall", draft);
  await flow.calls.deploy();
  const change = { ...CHANGE, flow: flow.id };
  await expect(use("draft", change)).rejects.toThrow("flow_read first");
  const read = await use("read", { flow: flow.id });
  expect(read).toMatchObject({ isDeployed: true, nodes: { door: { object: "a device that you may not use" }, lamp: { name: "hall lamp" } } });

  expect(await use("draft", change)).not.toHaveProperty("errors");
  const after = (await flow.ins.draft.get())!;
  expect(after.layout).toMatchObject(draft.layout);
  expect(Object.keys(after.layout!).sort()).toEqual(["both", "door", "lamp", "motion", "night", "wait"]);
  expect(after.links!.c).toEqual(draft.links.c);
  expect(await use("read")).toEqual([{ flow: flow.id, name: "Flow", status: "running" }]);

  await use("deploy", { flow: flow.id });
  expect(asked[0]!.text).toContain("It can change: hall lamp, Front door");
  expect(asked[0]!.text).toContain("Changed:\n  Off delay: seconds from 120 to 300");
  expect(asked[0]!.text).toContain("Removed:\n  Motion in the hall: motion → Off delay: input");
});

test("what somebody else has changed is not lost, and not deployed without being seen", async () => {
  const { setup, use, person } = await start();
  const { flow: id } = await use("draft", LIGHT);
  const flow = setup.user.object(id, "Flow@1");
  // Moving a node is not a change of what the flow does.
  await flow.ins.draft.patch({ layout: { lamp: [1000, 400] } });
  await use("draft", { flow: id, nodes: { wait: { ins: { seconds: 60 } } } });
  expect((await flow.ins.draft.get())!.layout!.lamp).toEqual([1000, 400]);

  await flow.ins.draft.patch({ nodes: { wait: { ins: { seconds: 5 } } } });
  await expect(use("draft", { flow: id, nodes: { wait: { ins: { seconds: 90 } } } })).rejects.toThrow("Read the flow again");
  expect((await flow.ins.draft.get())!.nodes!.wait!.ins).toEqual({ seconds: 5 });

  // While a person looks at the question.
  person.before = () => flow.ins.draft.patch({ nodes: { wait: { ins: { seconds: 1 } } } });
  await expect(use("deploy", { flow: id })).rejects.toThrow("Somebody has changed the draft");
  expect(await flow.outs.active.get()).toBeNull();
});

describe("what the agent may not do", () => {
  const lamp = { nodes: { lamp: { object: "home/hall-lamp" }, on: { create: "logic.Constant", ins: { value: true } } } };
  test.each([
    ["a device that it may not see", { nodes: { door: { object: "home/door" } } }, "There is no object"],
    ["a device that is not there", { nodes: { door: { object: "home/nothing" } } }, "There is no object"],
    ["a node type that is not there", { nodes: { a: { create: "logic.Magic" } } }, "no node type"],
    ["an agent, which could have more rights", { nodes: { a: { create: "Agent@1" } } }, "no node type"],
    ["a flow", { nodes: { a: { create: "Flow@1" } } }, "no node type"],
    ["a setting that is not there", { nodes: { a: { create: "time.Delay", ins: { minutes: 2 } } } }, "It has: input, seconds"],
    ["a setting of the wrong type", { nodes: { a: { create: "time.Delay", ins: { seconds: "soon" } } } }, "a.seconds: "],
    ["settings on a device", { nodes: { a: { object: "home/fan", ins: { on: true } } } }, "has no settings"],
    ["a link to a node that is not there", { ...lamp, links: [{ from: "on.value", to: "fan.on" }] }, 'no node "fan"'],
    ["nothing", {}, "changes nothing"],
  ])("%s", async (_, args, problem) => {
    const { setup, use } = await start();
    await expect(use("draft", { name: "Try", ...args })).rejects.toThrow(problem);
    await Bun.sleep(5);
    const found = setup.user.discover("Flow@1");
    await found.ready;
    expect(found.objects).toEqual([]);
  });

  test("a link to something that it may only read, or that a person has put there", async () => {
    const { setup, use } = await start({ all: { access: "read" } });
    const links = [{ from: "on.value", to: "lamp.on" }];
    await expect(use("draft", { name: "Try", ...lamp, links })).rejects.toThrow("may only read hall lamp");
    const flow = await setup.newFlow("door", { nodes: { door: { object: "home/door" }, lamp: { object: "home/hall-lamp" } }, links: {} });
    const mayUse: Rules = { all: { access: "use" }, lock: { select: { object: "home/door" }, access: "none" } };
    await use("read", { flow: flow.id }, mayUse);
    const on = { nodes: { on: lamp.nodes.on } };
    await expect(use("draft", { flow: flow.id, ...on, links: [{ from: "on.value", to: "door.locked" }] }, mayUse)).rejects.toThrow("may not use the device");
    // The link is the same, but the node is now another device.
    await use("draft", { flow: flow.id, ...on, links }, mayUse);
    const bedroom = { nodes: { lamp: { object: "home/hall-lamp" } } };
    await expect(use("draft", { flow: flow.id, nodes: { lamp: { object: "home/door" } } }, mayUse)).rejects.toThrow("There is no object");
    await expect(use("draft", { flow: flow.id, ...bedroom }, mayUse)).rejects.toThrow("changes nothing");
  });
});

test("a draft with problems is kept, told about and not deployed", async () => {
  const { use, asked } = await start();
  const wrong = { ...LIGHT, links: [{ from: "motion.active", to: "wait.input" }, "wait.output -> lamp.on"] };
  const { flow, errors } = await use("draft", wrong);
  expect(errors).toEqual({ "links.l1": expect.stringContaining('no output, event or call output "active"') });
  await expect(use("deploy", { flow })).rejects.toThrow("has errors");
  expect(asked).toEqual([]);
  const correct = { flow, removeLinks: [{ from: "motion.active", to: "wait.input" }], links: [{ from: "motion.outs.motion", to: "wait.input" }] };
  expect(await use("draft", correct)).not.toHaveProperty("errors");
});

test("nodes that the agent adds do not cover each other, and go from left to right", async () => {
  const { setup, use } = await start();
  const { flow: id } = await use("draft", examples[1]);
  const { nodes = {}, links = {}, layout = {} } = (await setup.user.object(id, "Flow@1").ins.draft.get())!;
  const types = new Map<string, any>();
  for (const type of ["acme.Motion@1", "Lamp@1", "time.TimeOfDay@1", "logic.And@1", "time.OffDelay@1"]) types.set(type, await setup.user.describe(type));
  const around = {
    type: (type: string) => types.get(type),
    typeOfObject: (object: string) => (object.endsWith("motion") ? "acme.Motion@1" : "Lamp@1"),
    isOffered: () => true,
    isA: (a: string, b: string) => a === b,
  };
  const boxes = Object.keys(nodes).map((id) => ({ id, x: layout[id]![0]!, y: layout[id]![1]!, ...sizeOf(id, { nodes, links, layout }, around) }));
  for (const a of boxes) {
    for (const b of boxes) {
      const isApart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      if (a !== b) expect(isApart, `${a.id} and ${b.id}`).toBe(true);
    }
  }
  for (const { from, to } of Object.values(links)) {
    expect(layout[from.split(".")[0]!]![0]!).toBeLessThan(layout[to.split(".")[0]!]![0]!);
  }
  expect(isSameNode(nodes.wait, { create: "time.OffDelay@1", ins: { seconds: 120 } })).toBe(true);
});

describe("code", () => {
  const { description, kind, ...double } = {
    kind: "function", name: "Double", description: "Twice as much", ins: { input: "number" }, outs: { output: "number" }, code: "return { output: ins.input * 2 };",
  };
  test("a function can be tried before it is saved", async () => {
    const setup = await Setup.start();
    const attempt = (content: object, values: object) =>
      setup.user.object("flow/Functions", "Functions@1").calls.try({ ...double, ...content, values } as never);
    expect(await attempt({}, { input: 4 })).toEqual({ outs: { output: 8 } });
    await expect(attempt({}, {})).rejects.toThrow("input needs a value");
    await expect(attempt({}, { input: "x" })).rejects.toThrow("input");
    await expect(attempt({ code: "return { other: 1 };" }, { input: 4 })).rejects.toThrow('no output "other"');
    await expect(attempt({ code: "return {" }, { input: 4 })).rejects.toThrow("mistakes");
    await until(async () => Object.keys((await setup.user.object("flow/Functions", "Functions@1").outs.functions.get())!).length === 0);
  });

  test("mistakes are told before a person is asked, and only what was saved counts", async () => {
    const { setup, use, asked, answers, person } = await start();
    const all = { kind, description, ...double };
    await expect(use("code", { ...all, name: "double" })).rejects.toThrow("capital letter");
    await expect(use("code", { ...all, code: "return {" })).rejects.toThrow("mistake");
    await expect(use("code", { ...all, ins: { input: "numbr" } })).rejects.toThrow("not right");
    await expect(use("code", { ...all, outs: {} })).rejects.toThrow("at least one output");
    expect(asked).toEqual([]);
    answers.push("Yes");
    await expect(use("code", all)).rejects.toThrow("not saved");
    // What was saved can be used at once.
    person.before = async () => void answers.push((await setup.user.object("flow/Functions", "Functions@1").calls.save(double)).type);
    await use("code", all);
    const nodes = { four: { create: "Constant", ins: { value: 4 } }, double: { create: "function.Double" } };
    expect(await use("draft", { nodes, links: ["four.value -> double.input"] })).not.toHaveProperty("errors");
  });
});
