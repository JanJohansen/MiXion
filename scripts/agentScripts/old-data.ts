// Makes a data folder with at least one of everything that MiXion stores, as the version before the
// refactoring of 2026-12-22 stored it. It uses the names from then, so it must run in a copy of that version:
//
//   node copy.mjs 7b7407f old
//   node old-data.mjs                copies this file into that version, and runs it there
//
// The result is in the folder that MADE_DATA names, and `upgrade.mjs` converts and uses it.
import { readFileSync } from "node:fs";
import { createHub, type Hub } from "../../packages/sdk/src";
import { memoryKey } from "../../packages/sdk/src/keys";

const { MIXION_URL: url = "", SETUP_CODE = "", MODEL = "http://127.0.0.1:7497", READY = "Everything has been made" } = process.env;
const MCP_PORT = Number(process.env.MCP_PORT ?? 7496);
type Anything = any;

/** Waits until something is there, and tells what is missing if that takes too long. */
async function until<T>(what: string, look: () => T | Promise<T>, withinMs = 12_000): Promise<NonNullable<T>> {
  const end = Date.now() + withinMs;
  while (true) {
    const found = await look();
    if (found) return found as NonNullable<T>;
    if (Date.now() > end) throw new Error(`This did not happen: ${what}`);
    await Bun.sleep(50);
  }
}
const kept: Record<string, string> = {};
const keyFor = (uid: string) => {
  const store = memoryKey();
  return { get: store.get, set: (key: string) => (store.set(key), void (kept[uid] = key)) };
};
const connect = (uid: string, name: string, wants = {}) => createHub({ url, uid, name, wants, keys: keyFor(uid), onWarning: () => {} });
const read = (hub: Hub, id: string, port: string) =>
  new Promise<Anything>((done) => {
    const stop = (hub.object(id) as Anything).port(port).subscribe((value: unknown) => {
      done(value);
      setTimeout(() => stop());
    });
  });

const admin = connect("old-admin", "The old administrator");
await until("the hub answers", () => admin.status === "waiting");
await admin.setUp(SETUP_CODE);
await admin.ready;
const found = admin.discover("*", { internal: true });
await found.ready;
const online = (id: string) => found.objects.find((object) => object.id === id && object.online);
const object = async (id: string): Promise<Anything> => {
  await until(id, () => online(id));
  return admin.object(id);
};
const isOffered = (type: string) =>
  until(`somebody offers ${type}`, async () => {
    let is = false;
    const stop = admin.offers.watch((offer) => void (offer.type === type && (is = true)));
    await Bun.sleep(100);
    stop();
    return is;
  });
/** Creates something that may still need the program that offers it. */
const create = async (type: string, options = {}): Promise<Anything> => {
  await isOffered(type);
  return admin.create(type, options);
};

// --- A client that has been approved, and one that has been given less than it asked for ---

const house = connect("old-house", "The old house", { share: ["Lamp", "example.*"], control: ["Lamp"], read: ["Lamp"] });
const devices = await object("hub/devices");
const asks = await until("the house asks", async () => Object.entries((await read(admin, "hub/devices", "outs.waiting")) ?? {})[0] as Anything);
await devices.calls.approve({ id: asks[0], permissions: { ...asks[1].wants, control: [] } });
await house.ready;
const lamp = await house.share("Lamp@1", { key: "lamp", name: "Old lamp", labels: { room: "Hall" } });
lamp.outs.on.set(true);
lamp.outs.brightness.set(40);
const Worker = await house.defineType({
  name: "example.Worker",
  version: 1,
  description: "Has the same names as what is renamed, and must stay as it is",
  outs: { state: { type: "enum", options: ["idle", "failed"] }, problem: "string" },
  events: { heard: { data: { text: "string" } } },
});
const worker = await house.share(Worker, { key: "worker", name: "Old worker" });
worker.outs.state.set("failed");
worker.outs.problem.set("Nothing to do");

// --- Plugins ---

const plugins = await object("host/plugins");
const approve = async (id: string) => {
  const list = await until(id, async () => (await read(admin, "host/host", "outs.about"))?.[id]);
  await plugins.calls.approve({ plugin: id, asksFor: list.asksFor, parts: list.parts });
};
await Promise.all(["homeassistant", "sherpa", "cameras", "mcp", "models", "pi"].map(approve));
await plugins.calls.configure({ plugin: "models", values: { servers: { pretend: { name: "Pretend", address: MODEL } } } });
await plugins.calls.configure({ plugin: "mcp", values: { port: MCP_PORT } });

// --- Flows, with what they can have ---

const functions = await object("plugin-flow/Functions");
await functions.calls.save({ name: "Double", ins: { input: { type: "number" } }, outs: { output: { type: "number" } }, code: "return { output: ins.input * 2 };" });
await functions.calls.save({ name: "Double", ins: { input: { type: "number" } }, outs: { output: { type: "number" } }, code: "return { output: ins.input + ins.input };" });
await functions.calls.saveScript({
  name: "Watch",
  ins: { input: { type: "string", default: "" } },
  outs: { problem: { type: "string" } },
  events: { heard: { data: { text: "string" } } },
  calls: {},
  code: 'ins.input.onChange((state) => { if (state === "failed") outs.problem.set("It failed"); });',
});
const shared = await object("plugin-flow/SharedValues");
await shared.calls.make({ name: "Somebody is home", kind: "boolean" });
await shared.calls.make({ name: "Old state", kind: "choice", options: ["idle", "failed"] });

const flow = await create("Flow@1", { key: "everything", name: "Everything" });
const nodes = {
  lamp: { object: lamp.id },
  worker: { object: worker.id },
  ear: { create: "SpeechToText@1" },
  mouth: { create: "TextToSpeech@1" },
  agent: { create: "Agent@1", ins: { instructions: "Be short", tools: { lamps: { select: { type: "Lamp" }, access: "use" } } } },
  conversation: { create: "basic.Session@1" },
  ask: { create: "AskAgent@1" },
  tool: { create: "ai.Tool@1", ins: { name: "door", description: "Opens the door" } },
  screen: { create: "video.Screen@1" },
  isFailed: { create: "logic.Equals@1", ins: { b: "failed" } },
  cleaner: { object: "plugin-sherpa/dpdfnet" },
  isCleanerFailed: { create: "logic.Equals@1", ins: { b: "failed" } },
  isWorkerFailed: { create: "logic.Equals@1", ins: { b: "failed" } },
  log: { create: "logic.Log@1" },
  double: { create: "flow.Double@1", ins: { input: 3 } },
  watch: { create: "flow.Watch@1" },
  home: { object: "plugin-flow/SomebodyIsHome" },
};
const links = {
  question: { from: "ear.heard", to: "conversation.send" },
  who: { from: "agent.agent", to: "conversation.agent" },
  answer: { from: "conversation.writing", to: "mouth.text" },
  interrupt: { from: "ear.began", to: "mouth.stop" },
  state: { from: "ear.state", to: "watch.input" },
  cleanerState: { from: "cleaner.state", to: "isCleanerFailed.a" },
  sessionState: { from: "conversation.state", to: "isFailed.a" },
  workerState: { from: "worker.state", to: "isWorkerFailed.a" },
  workerHeard: { from: "worker.heard", to: "ask.ask" },
  askWho: { from: "agent.agent", to: "ask.agent" },
  problem: { from: "ear.problem", to: "log.input" },
};
const typeOf = async (name: string) => (await read(admin, "plugin-flow/Functions", "outs.functions"))?.[name]?.type ?? (await read(admin, "plugin-flow/Functions", "outs.scripts"))?.[name]?.type;
nodes.double.create = await until("the function has a type", () => typeOf("Double"));
nodes.watch.create = await until("the script has a type", () => typeOf("Watch"));
for (const { create } of Object.values(nodes) as { create?: string }[]) if (create) await isOffered(create);
await object("plugin-sherpa/dpdfnet");
await flow.ins.draft.set({ nodes, links, layout: {} });
await Bun.sleep(300);
const problems = Object.entries((await read(admin, flow.id, "outs.problems")) ?? {});
if (problems.length > 0) console.log("The flow has problems:", problems);
await flow.calls.deploy({});
// An earlier version runs, and the draft is another one.
await flow.ins.draft.patch({ links: { problem: null, mouthProblem: { from: "mouth.problem", to: "log.input" } } });

const stopped = await create("Flow@1", { key: "doorbell", name: "Somebody at the door", ins: { autostart: false } });
await stopped.ins.draft.set(JSON.parse(readFileSync(`${import.meta.dir}/../../examples/flows/somebody-at-the-door-video.json`, "utf8")).draft);

// --- Agents, sessions, and a program outside MiXion ---

const provider = await until("the model server is there", () => found.objects.find(({ type, id }) => type === "ModelProvider@1" && id.includes("pretend")));
const agent = await create("Agent@1", {
  key: "assistant",
  name: "Old assistant",
  ins: {
    model: { provider: provider.id, name: "tester" },
    instructions: "You are an old assistant",
    harness: "plugin-pi/harness",
    tools: { worker: { select: { object: worker.id }, access: "ask" }, all: { select: {}, access: "read" } },
  },
});
await devices.calls.setAgent({
  agent: agent.id,
  permissions: { share: [], read: ["*"], control: ["Lamp"], edit: [], create: [], act: [], record: false, code: false, system: false, admin: false },
});
const manager = await object("plugin-chat/sessions");
const { session } = await manager.calls.start({ agent: agent.id, text: "First question" });
await until("the session has answered", async () => (await read(admin, session, "outs.answer")) || null);
await manager.ins.rules.set({ flows: { select: { startedBy: "flow" }, keepDays: 7, keepLast: 2 } });
const { session: broken } = await manager.calls.start({ agent: agent.id, text: "Please fail" });
await until("the session has failed", async () => (await read(admin, broken, "outs.state")) === "failed");

const outside = await create("OutsideAgent@1", { key: "claude", name: "Old outside agent", ins: { tools: { lamps: { select: { type: "Lamp" }, access: "ask" } } } });
const { token } = await outside.calls.newToken({});

// --- A voice ---

/** One second of a tone after another, since a sample needs at least two. */
function tone(seconds: number, rate = 16_000): string {
  const samples = seconds * rate;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let at = 0; at < samples; at++) wav.writeInt16LE(Math.round(Math.sin(at / 12) * 8000), 44 + at * 2);
  return wav.toString("base64");
}
const voices = await object("plugin-audio/voices");
const { object: voice } = await voices.calls.create({ name: "Old voice", text: "A tone", wav: tone(3) });

// --- Dashboards and groups ---

const groups = await object("plugin-dashboard/ScenesMaker");
const { object: group } = await groups.calls.make({ name: "Old group", members: [lamp.id] });
await until("the group is there", () => online(group));
await (admin.object(group) as Anything).calls.save({ scene: "Evening" });
const ear = await until("the node for speech", () => found.objects.find(({ type }) => type === "SpeechToText@1"));
const dashboard = await create("Dashboard@1", { key: "hall", name: "Old dashboard" });
const tile = (tile: object, at: number) => ({ tile, at });
const tiles = {
  lamp: tile({ kind: "object", object: lamp.id }, 0),
  agent: tile({ kind: "object", object: agent.id }, 2),
  state: tile({ kind: "value", object: ear.id, port: "outs.state" }, 4),
  worker: tile({ kind: "value", object: worker.id, port: "outs.problem" }, 6),
  graph: tile({ kind: "graph", ports: [`${lamp.id}#outs.brightness`, `${ear.id}#outs.problem`] }, 8),
};
await dashboard.ins.content.set({
  tiles: Object.fromEntries(Object.entries(tiles).map(([id, { tile }]) => [id, tile])),
  grid: Object.fromEntries(Object.entries(tiles).map(([id, { at }]) => [id, [0, at, 3, 2]])),
});

// --- Links without a flow, and history ---

await admin.link(`${worker.id}#outs.problem`, `${(await create("logic.Log@1", { key: "own-log", name: "Old log" })).id}#ins.input`);
const asker = await create("AskAgent@1", { key: "own-asker", name: "Old asker" });
await admin.link(`${ear.id}#events.heard`, `${asker.id}#calls.ask`);
const history = await object("plugin-recorder/main");
await history.ins.rules.set({
  brightness: { select: { type: "Lamp", port: "outs.brightness" }, keepDays: 100 },
  ears: { select: { object: ear.id, port: "outs.state" } },
  heard: { select: { object: ear.id, port: "events.heard" } },
  worker: { select: { object: worker.id, port: "outs.problem" } },
  flows: { select: { type: "Flow", port: "outs.problems" } },
});
await until("the ports are recorded", async () => (await read(admin, history.id, "outs.ports")) >= 5).catch(async (error) => {
  console.log(await read(admin, history.id, "outs.rules"), await read(admin, history.id, "outs.ports"));
  throw error;
});
for (const value of [10, 20, 30]) {
  lamp.outs.brightness.set(value);
  await Bun.sleep(150); // Values that come together are one change.
}
worker.outs.problem.set("Something to do");
await until("the Recorder has written", async () => {
  const { entries } = await (admin.object(lamp.id) as Anything).outs.brightness.history({ last: 10 });
  return entries.length >= 3;
});
await Bun.sleep(1500); // The hub and the Recorder write together, up to a second later.
console.log(JSON.stringify({ keys: kept, agent: agent.id, session, broken, outside: outside.id, token, voice, group, dashboard: dashboard.id, flow: flow.id, ear: ear.id, lamp: lamp.id, worker: worker.id }));
console.log(READY);
process.exit(0);
