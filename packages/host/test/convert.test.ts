// The conversion of what MiXion stored before the terms were renamed, and before a session was divided into a
// session and a harness (docs/REFACTORING.md, steps 2 and 5).

import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHub } from "@mixion/hub";
import { backUp, restore } from "../src/backup";
import { convert, convertFlowFile, tryConvert } from "../src/convert";

let root: string;
let data: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mixion-convert-"));
  data = join(root, "data");
  mkdirSync(join(data, "plugins/recorder"), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

type Row = Record<string, unknown>;
interface Old {
  types?: Row[];
  objects?: Row[];
  links?: Row[];
  recorded?: Row[];
  mandates?: Row[];
  devices?: Row[];
  agents?: Row[];
  values?: Record<string, Row>;
  /** What was recorded: an object, a port and the values. */
  history?: [object: string, port: string, ...values: unknown[]][];
  approvals?: Row;
}
const LISTS = ["types", "objects", "links", "recorded", "mandates"] as const;

/** The databases as version 5 of the hub and version 1 of the Recorder made them, or versions 6 and 2. */
function writeOld(old: Old, version: 5 | 6 = 5): void {
  const clients = version === 5 ? "devices" : "clients";
  const hub = new Database(join(data, "hub.sqlite"), { create: true });
  for (const table of LISTS) {
    hub.run(`CREATE TABLE ${table} (position INTEGER PRIMARY KEY, data TEXT NOT NULL)`);
    (old[table] ?? []).forEach((row, position) => hub.run(`INSERT INTO ${table} VALUES (?, ?)`, [position, JSON.stringify(row)]));
  }
  hub.run(`CREATE TABLE ${clients} (uid TEXT PRIMARY KEY, data TEXT NOT NULL)`);
  for (const row of old.devices ?? []) hub.run(`INSERT INTO ${clients} VALUES (?, ?)`, [row.uid as string, JSON.stringify(row)]);
  hub.run("CREATE TABLE agents (id TEXT PRIMARY KEY, data TEXT NOT NULL)");
  for (const row of old.agents ?? []) hub.run("INSERT INTO agents VALUES (?, ?)", [row.id as string, JSON.stringify(row)]);
  hub.run("CREATE TABLE object_values (object TEXT PRIMARY KEY, data TEXT NOT NULL)");
  for (const [object, row] of Object.entries(old.values ?? {})) hub.run("INSERT INTO object_values VALUES (?, ?)", [object, JSON.stringify(row)]);
  hub.run(`PRAGMA user_version = ${version}`);
  hub.close();

  const recorder = new Database(join(data, "plugins/recorder/history.sqlite"), { create: true });
  recorder.run("CREATE TABLE ports (id INTEGER PRIMARY KEY, object TEXT NOT NULL, port TEXT NOT NULL, keep_days INTEGER NOT NULL, UNIQUE (object, port))");
  recorder.run(
    "CREATE TABLE entries (port INTEGER NOT NULL, time INTEGER NOT NULL, run INTEGER NOT NULL, seq INTEGER NOT NULL, value TEXT NOT NULL, PRIMARY KEY (port, time, run, seq)) WITHOUT ROWID",
  );
  (old.history ?? []).forEach(([object, port, ...values], id) => {
    recorder.run("INSERT INTO ports VALUES (?, ?, ?, 30)", [id, object, port]);
    values.forEach((value, seq) => recorder.run("INSERT INTO entries VALUES (?, ?, 1, ?, ?)", [id, 1000 + seq, seq, JSON.stringify(value)]));
  });
  recorder.run(`PRAGMA user_version = ${version - 4}`);
  recorder.close();
  if (old.approvals) writeFileSync(join(data, "plugins.json"), JSON.stringify(old.approvals));
}

function readNew(folder = data) {
  const hub = new Database(join(folder, "hub.sqlite"));
  const all = (sql: string) => hub.query(sql).all() as { data: string; object?: string }[];
  const lists = Object.fromEntries(LISTS.map((table) => [table, all(`SELECT data FROM ${table} ORDER BY position`).map(({ data }) => JSON.parse(data))]));
  const rest = {
    clients: all("SELECT data FROM clients").map(({ data }) => JSON.parse(data)),
    agents: all("SELECT data FROM agents").map(({ data }) => JSON.parse(data)),
    values: Object.fromEntries(all("SELECT object, data FROM object_values").map(({ object, data }) => [object!, JSON.parse(data)])),
    tables: all("SELECT name AS data FROM sqlite_master WHERE type = 'table'").map(({ data }) => data),
  };
  hub.close();
  const recorder = new Database(join(folder, "plugins/recorder/history.sqlite"));
  const history = recorder.query("SELECT ports.object, ports.port, entries.value FROM ports JOIN entries ON entries.port = ports.id ORDER BY ports.id, entries.time").all() as Row[];
  recorder.close();
  return { ...(lists as Record<(typeof LISTS)[number], any[]>), ...rest, history: history.map(({ object, port, value }) => [object, port, JSON.parse(value as string)]) };
}

/** Converts the data folder, and returns what a person must look at. */
async function run(old: Old, version: 5 | 6 = 5): Promise<string[]> {
  writeOld(old, version);
  return (await convert({ root, data, backup: join(root, "backup") })).notes;
}

const object = (id: string, type: string, lineage: string[] = [], more: Row = {}): Row => ({
  id, type, lineage: [type, ...lineage], name: id, labels: {}, parent: null, scope: "lan", online: false, offlineSince: null,
  internal: false, created: true, persist: true, recorded: [], missing: [], createdBy: { device: "admin" }, ...more,
});
const EAR = object("audio/ear", "SpeechToText@1");
const MODEL = object("sherpa/model", "TextToSpeechModel@1", ["SpeechModel@1"]);
const WORKER = object("house/worker", "example.Worker@1");
const link = (from: string, to: string): Row => ({ id: `${from}>${to}`, from, to, exclusive: false, createdBy: { device: "admin" }, through: { device: "plugin-flow" } });
const NONE = { share: [], read: [], control: [], edit: [], create: [], act: [], record: false, code: false, system: false, admin: false };
const { control: _, ...NEW_NONE } = { ...NONE, use: [] };

test("an object keeps its values under the new names, and says who created it", async () => {
  await run({
    objects: [object("chat/helper", "Agent@1"), object("mcp/claude", "OutsideAgent@1"), { ...EAR, recorded: ["outs.state", "events.heard"], missing: ["events.began"] }, object("hub/devices", "Devices@1"), WORKER],
    values: {
      "chat/helper": { "ins.model": { provider: "models/one", name: "small" }, "ins.tools": { ears: { select: { type: "SpeechModel" }, access: "read" }, list: { select: { object: "hub/devices" }, access: "none" } } },
      "mcp/claude": { "ins.tools": { all: { select: {}, access: "ask" } } },
      "house/worker": { "ins.tools": 3, "outs.problem": "none", "outs.state": "failed" },
    },
  });
  const { objects, values } = readNew();
  expect(objects.map(({ id, type, lineage, createdBy }) => [id, type, lineage, createdBy])).toEqual([
    ["chat/helper", "Agent@1", ["Agent@1"], { client: "admin" }],
    ["mcp/claude", "McpClient@1", ["McpClient@1"], { client: "admin" }],
    ["audio/ear", "SpeechToText@1", ["SpeechToText@1"], { client: "admin" }],
    ["hub/clients", "Clients@1", ["Clients@1"], { client: "admin" }],
    ["house/worker", "example.Worker@1", ["example.Worker@1"], { client: "admin" }],
  ]);
  expect(objects[2]).toMatchObject({ recorded: ["outs.status", "events.transcribed"], missing: ["events.speechStarted"] });
  expect(values).toEqual({
    "chat/helper": { "ins.languageModel": { provider: "models/one", name: "small" }, "ins.accessRules": { ears: { select: { type: "AudioModel" }, access: "read" }, list: { select: { object: "hub/clients" }, access: "none" } } },
    "mcp/claude": { "ins.accessRules": { all: { select: {}, access: "ask" } } },
    "house/worker": { "ins.tools": 3, "outs.problem": "none", "outs.state": "failed" },
  });
});

test("a link follows the new name of a port, by the type of its object and not by the name alone", async () => {
  const notes = await run({
    objects: [EAR, MODEL, WORKER],
    links: [
      link("audio/ear#events.heard", "chat/ask#calls.ask"),
      link("audio/ear#events.began", "audio/mouth#calls.stop"),
      link("sherpa/model#outs.problem", "flow/log#ins.input"),
      link("house/worker#events.heard", "chat/ask#calls.ask"),
      link("house/worker#outs.problem", "flow/log#ins.input"),
      link("hub/devices#outs.waiting", "flow/log#ins.input"),
      link("gone/thing#outs.problem", "flow/log#ins.input"),
    ],
  });
  const { links } = readNew();
  expect(links.map(({ from }) => from)).toEqual([
    "audio/ear#events.transcribed", "audio/ear#events.speechStarted", "sherpa/model#outs.error", "house/worker#events.heard", "house/worker#outs.problem", "hub/clients#outs.waiting", "gone/thing#outs.problem",
  ]);
  expect(links[0]).toMatchObject({ createdBy: { client: "admin" }, through: { client: "plugin-flow" } });
  expect(notes).toEqual([expect.stringContaining("gone/thing#outs.problem")]);
});

test("a type keeps its definition, with the new names of the types that it extends or refers to", async () => {
  await run({
    types: [
      { name: "acme.Voice", version: 1, extends: ["SpeechModel@1"], tags: [], ins: { helper: { type: "ref", of: "OutsideAgent@1" } }, outs: { state: { type: "enum", options: ["ready", "failed"], default: "ready" } }, events: {}, calls: {} },
      { name: "cameras.Camera", version: 1, extends: [], tags: [], ins: {}, outs: { video: { type: "video", formats: ["h264"] }, audio: { type: "audio" }, problem: { type: "string", default: "", persist: false } }, events: {}, calls: {} },
      { name: "example.Worker", version: 1, extends: [], tags: [], ins: {}, outs: { state: { type: "enum", options: ["idle", "failed"] }, problem: { type: "string" } }, events: { heard: { data: {} } }, calls: {} },
      { name: "seppia.Server", version: 1, extends: [], tags: [], ins: {}, outs: { status: { type: "enum", options: ["stopped", "failed"], default: "stopped" } }, events: {}, calls: {} },
    ],
    objects: [object("cameras/door", "cameras.Camera@1", [], { recorded: ["outs.problem"] }), object("acme/voice", "acme.Voice@1", ["SpeechModel@1"])],
  });
  const { types, objects } = readNew();
  expect(types[0]).toMatchObject({ extends: ["AudioModel@1"], ins: { helper: { of: "McpClient@1" } }, outs: { status: { options: ["ready", "error"] } } });
  expect(types[1]).toMatchObject({ extends: ["VideoSource@1", "AudioSource@1"], outs: { video: { type: "video" }, audio: { type: "audio" }, error: { type: "string" } } });
  expect(types[1].outs.video.formats).toBeUndefined();
  expect(types[2]).toMatchObject({ outs: { state: { options: ["idle", "failed"] }, problem: {} }, events: { heard: {} } });
  expect(types[3].outs.status.options).toEqual(["stopped", "error"]);
  expect(objects[0]).toMatchObject({ lineage: ["cameras.Camera@1", "VideoSource@1", "AudioSource@1"], recorded: ["outs.error"] });
  expect(objects[1].lineage).toEqual(["acme.Voice@1", "AudioModel@1"]);
});

test("a client keeps its key and its permissions, under the new names", async () => {
  const wants = { ...NONE, share: ["SpeechToTextModel", "SoundCleaner"], read: ["OutsideAgent", "Lamp"], control: ["SpeechModel"], edit: ["Lamp"] };
  const { edit: __, ...veryOld } = { ...NONE, control: ["Lamp"] };
  const row = (uid: string, permissions: Row) => ({ uid, name: uid, keyHash: "abc", permissions, answered: permissions, approved: 1, seen: 2 });
  await run({
    devices: [row("plugin-sherpa", wants), row("tablet", veryOld), row("plugin-cameras", { ...NONE, share: ["cameras.*"] }), row("plugin-homeassistant", { ...NONE, share: ["homeassistant.*", "Lamp"] })],
    agents: [{ id: "chat/helper", permissions: { ...NONE, read: ["*"], control: ["Lamp"] }, time: 3 }],
    mandates: [{ object: "flow/evening", by: { device: "admin", user: "jan" }, time: 4 }],
  });
  const { clients, agents, mandates, tables } = readNew();
  const permissions = { ...NEW_NONE, share: ["SpeechToTextModel", "NoiseSuppressionModel"], read: ["McpClient", "Lamp"], use: ["AudioModel"], edit: ["Lamp"] };
  expect(clients[0]).toEqual({ uid: "plugin-sherpa", name: "plugin-sherpa", keyHash: "abc", permissions, answered: permissions, approved: 1, seen: 2 });
  // Before there was a permission to edit, whoever could control something could also change it.
  expect(clients[1].permissions).toEqual({ ...NEW_NONE, use: ["Lamp"], edit: ["Lamp"] });
  expect(clients[2].permissions.share).toEqual(["cameras.*", "VideoSource", "AudioSource"]);
  expect(clients[3].answered.share).toEqual(["homeassistant.*", "Lamp", "VideoSource"]);
  expect(agents).toEqual([{ id: "chat/helper", permissions: { ...NEW_NONE, read: ["*"], use: ["Lamp"] }, time: 3 }]);
  expect(mandates).toEqual([{ object: "flow/evening", by: { client: "admin", user: "jan" }, time: 4 }]);
  expect(tables).toContain("clients");
  expect(tables).not.toContain("devices");
});

test("a plugin that was approved is still approved", async () => {
  await run({
    approvals: {
      sherpa: { permissions: { ...NONE, share: ["SoundCleaner"] }, isNew: false },
      cameras: { permissions: { ...NONE, share: ["cameras.*"] }, isNew: false },
      mine: { permissions: { ...NONE, control: ["Lamp"] }, operators: true, controls: true, isOff: true, isNew: true },
    },
  });
  expect(JSON.parse(readFileSync(join(data, "plugins.json"), "utf8"))).toEqual({
    sherpa: { permissions: { ...NEW_NONE, share: ["NoiseSuppressionModel"] }, isNew: false },
    cameras: { permissions: { ...NEW_NONE, share: ["cameras.*", "VideoSource", "AudioSource"] }, isNew: false },
    mine: { permissions: { ...NEW_NONE, use: ["Lamp"] }, nodeTypes: true, controls: true, isOff: true, isNew: true },
  });
});

const FLOW = {
  nodes: {
    ear: { create: "SpeechToText@1" },
    worker: { object: "house/worker" },
    model: { object: "sherpa/model" },
    agent: { create: "Agent@1", ins: { instructions: "Be short", tools: { all: { select: { type: "OutsideAgent" }, access: "read" } } }, shown: ["model", "thinking"] },
    screen: { create: "video.Screen@1" },
    isBroken: { create: "logic.Equals@1", ins: { b: "failed" } },
    isWorkerBroken: { create: "logic.Equals@1", ins: { b: "failed" } },
    session: { create: "basic.Session@1" },
    isSessionBroken: { create: "logic.Equals@1", ins: { b: "failed" } },
    watch: { create: "script.Watch@1" },
  },
  links: {
    heard: { from: "ear.heard", to: "session.send" },
    began: { from: "ear.began", to: "session.stop", exclusive: true },
    broken: { from: "model.state", to: "isBroken.a" },
    workerBroken: { from: "worker.state", to: "isWorkerBroken.a" },
    workerHeard: { from: "worker.heard", to: "session.send" },
    sessionBroken: { from: "session.state", to: "isSessionBroken.a" },
    watched: { from: "model.state", to: "watch.input" },
    model: { from: "worker.problem", to: "agent.model" },
  },
  layout: { ear: [0, 0] },
};
const NEW_FLOW = {
  nodes: {
    ...FLOW.nodes,
    agent: { create: "Agent@1", ins: { instructions: "Be short", accessRules: { all: { select: { type: "McpClient" }, access: "read" } } }, shown: ["languageModel", "thinking"] },
    screen: { create: "video.VideoPlayer@1" },
    isBroken: { create: "logic.Equals@1", ins: { b: "error" } },
    session: { create: "basic.Harness@1" },
    isSessionBroken: { create: "logic.Equals@1", ins: { b: "error" } },
  },
  links: {
    ...FLOW.links,
    heard: { from: "ear.transcribed", to: "session.send" },
    began: { from: "ear.speechStarted", to: "session.stop", exclusive: true },
    broken: { from: "model.status", to: "isBroken.a" },
    watched: { from: "model.status", to: "watch.input" },
    sessionBroken: { from: "session.status", to: "isSessionBroken.a" },
    model: { from: "worker.problem", to: "agent.languageModel" },
  },
  layout: { ear: [0, 0] },
};

test("a flow has the new names in its draft and in what runs, and compares a status with the new value", async () => {
  const notes = await run({
    objects: [object("flow/evening", "Flow@1"), WORKER, MODEL],
    values: { "flow/evening": { "ins.draft": FLOW, "outs.active": FLOW, "outs.deployedBy": { device: "admin", user: "", agent: "" } } },
  });
  expect(readNew().values).toEqual({
    "flow/evening": { "ins.draft": NEW_FLOW, "outs.active": NEW_FLOW, "outs.deployedBy": { client: "admin", user: "", agent: "" } },
  });
  // What the script does with the status is in its code, so a person must look at it.
  expect(notes).toEqual([expect.stringMatching(/flow\/evening.*model\.status.*watch\.input.*"failed".*"error"/)]);
});

test("a function and a script are kept with their earlier versions, and code with an old value is reported", async () => {
  const functions = { Mean: { type: "function.Mean@2", ins: {}, outs: {}, code: "return { output: 1 };", old: { 1: { ins: {}, outs: {}, code: 'return { output: ins.a === "failed" || ins.b.device };' } } } };
  const scripts = { Watch: { type: "script.Watch@1", ins: {}, outs: { problem: { type: "string" } }, events: {}, calls: {}, code: 'if (ins.input.value === "problem") outs.problem.set("Oh");', old: {} } };
  const notes = await run({
    objects: [object("flow/Functions", "Functions@1")],
    values: { "flow/Functions": { "outs.functions": functions, "outs.scripts": scripts } },
  });
  expect(readNew().values["flow/Functions"]).toEqual({ "outs.functions": functions, "outs.scripts": scripts });
  expect(notes).toEqual([expect.stringMatching(/function Mean, version 1,.*"failed"/), expect.stringMatching(/function Mean, version 1,.*\.client/), expect.stringMatching(/script Watch.*"problem"/)]);
});

test("questions of nodes, dashboards, groups and rules of the Recorder have the new names", async () => {
  await run({
    objects: [EAR, object("chat/ask", "AskAgent@1"), object("dashboard/hall", "dashboard.Hall@1", ["Dashboard@1"]), object("dashboard/group", "Scenes@1"), object("recorder/main", "Recorder@1"), object("chat/helper", "Agent@1"), WORKER],
    values: {
      "chat/ask": { "outs.problem": "No", "outs.queued": [{ question: "Why?", device: "admin" }] },
      "dashboard/hall": { "ins.content": { tiles: { ear: { kind: "value", object: "audio/ear", port: "outs.state" }, worker: { kind: "value", object: "house/worker", port: "outs.state" }, graph: { kind: "graph", ports: ["audio/ear#outs.problem", "house/worker#outs.problem"] }, bell: { kind: "button", port: "events.heard" } } } },
      "dashboard/group": { "outs.values": { Evening: { "chat/helper": { model: null }, "house/worker": { model: 1 } } } },
      "recorder/main": {
        "ins.rules": { ear: { select: { object: "audio/ear", port: "events.heard" } }, models: { select: { type: "SpeechModel", port: "outs.state" }, keepDays: 5 }, worker: { select: { object: "house/worker", port: "outs.problem" } } },
        "outs.rules": { ear: { ports: 1, problem: "", createdBy: { device: "admin", user: "" } } },
      },
    },
  });
  expect(readNew().values).toEqual({
    "chat/ask": { "outs.error": "No", "outs.queued": [{ question: "Why?", client: "admin" }] },
    "dashboard/hall": { "ins.content": { tiles: { ear: { kind: "value", object: "audio/ear", port: "outs.status" }, worker: { kind: "value", object: "house/worker", port: "outs.state" }, graph: { kind: "graph", ports: ["audio/ear#outs.error", "house/worker#outs.problem"] }, bell: { kind: "button", port: "events.heard" } } } },
    "dashboard/group": { "outs.values": { Evening: { "chat/helper": { languageModel: null }, "house/worker": { model: 1 } } } },
    "recorder/main": {
      "ins.rules": { ear: { select: { object: "audio/ear", port: "events.transcribed" } }, models: { select: { type: "AudioModel", port: "outs.status" }, keepDays: 5 }, worker: { select: { object: "house/worker", port: "outs.problem" } } },
      "outs.rules": { ear: { ports: 1, error: "", createdBy: { client: "admin", user: "" } } },
    },
  });
});

test("history stays with its port, and a recorded status has the new value", async () => {
  await run({
    objects: [EAR, MODEL, WORKER, object("flow/evening", "Flow@1"), object("flow/tool", "ai.Tool@1", ["Tool@1"])],
    recorded: [{ object: "audio/ear", by: "plugin-recorder", ports: ["events.heard", "outs.state"] }],
    history: [
      ["audio/ear", "events.heard", { text: "failed" }],
      ["sherpa/model", "outs.state", "ready", "failed"],
      ["house/worker", "outs.state", "failed"],
      ["flow/evening", "outs.status", "running", "problem"],
      ["flow/tool", "events.finished", { text: "", problem: "Late" }],
    ],
  });
  const { history, recorded } = readNew();
  expect(recorded).toEqual([{ object: "audio/ear", by: "plugin-recorder", ports: ["events.transcribed", "outs.status"] }]);
  expect(history).toEqual([
    ["audio/ear", "events.transcribed", { text: "failed" }],
    ["sherpa/model", "outs.status", "ready"],
    ["sherpa/model", "outs.status", "error"],
    ["house/worker", "outs.state", "failed"],
    ["flow/evening", "outs.status", "running"],
    ["flow/evening", "outs.status", "error"],
    ["flow/tool", "events.finished", { text: "", error: "Late" }],
  ]);
});

test("a file with a flow is converted, with the types of its objects from the file", () => {
  const file = {
    mixion: "flow", version: 1, name: "Evening", draft: FLOW, plugins: [], code: {},
    devices: { "house/worker": { name: "Worker", type: "example.Worker@1" }, "sherpa/model": { name: "Model", type: "TextToSpeechModel@1" }, "mcp/one": { name: "Claude", type: "OutsideAgent@1" } },
  };
  const { file: converted, notes } = convertFlowFile(file);
  expect(converted).toEqual({
    ...file, version: 3, draft: NEW_FLOW,
    devices: { ...file.devices, "mcp/one": { name: "Claude", type: "McpClient@1" } },
  });
  expect(notes).toHaveLength(1);
  expect(() => convertFlowFile(converted)).toThrow("has the new names already");
  expect(() => convertFlowFile({ version: 1 })).toThrow("does not contain a flow");
});

// --- From version 6, where a session was one object ---

const BASIC = "plugin-basic/evening.talk";
const session = (id: string, more: Row = {}) => object(id, "basic.Session@1", ["Session@1"], more);
const NODE = session(BASIC, { parent: "plugin-flow/evening" });

test("old sessions are left out, with everything about them", async () => {
  mkdirSync(join(data, "plugins/pi/conversations/one"), { recursive: true });
  const by = { client: "admin" };
  const notes = await run({
    types: [
      { name: "basic.Session", version: 1, extends: ["Session@1"], tags: [], ins: {}, outs: {}, events: {}, calls: {} },
      { name: "example.Worker", version: 1, extends: [], tags: [], ins: { chat: { type: "ref", of: "Session@1" } }, outs: {}, events: {}, calls: {} },
    ],
    objects: [session("plugin-basic/new-1"), session("plugin-basic/new-2"), NODE, object("plugin-basic/harness", "Harness@1"), WORKER],
    links: [
      { ...link("plugin-flow/evening.ear#events.transcribed", `${BASIC}#calls.send`), createdBy: by, through: { client: "plugin-flow" } },
      { ...link("house/worker#events.heard", "plugin-basic/new-1#calls.send"), createdBy: by, through: null },
      { ...link("house/worker#outs.state", "flow/log#ins.input"), createdBy: by, through: null },
    ],
    recorded: [{ object: BASIC, by: "plugin-recorder", ports: ["outs.state"] }],
    mandates: [{ object: "plugin-basic/new-1", by, time: 4 }],
    values: { "plugin-basic/new-1": { "outs.answer": "Hello" }, "house/worker": { "outs.state": "failed" } },
  }, 6);
  const { types, objects, links, recorded, mandates, values } = readNew();
  expect(types.map(({ name }) => name)).toEqual(["example.Worker"]);
  expect(types[0].ins.chat.of).toBe("Harness@1");
  expect(objects.map(({ id }) => id)).toEqual(["house/worker"]);
  expect(links.map(({ from }) => from)).toEqual(["house/worker#outs.state"]);
  expect([recorded, mandates, values]).toEqual([[], [], { "house/worker": { "outs.state": "failed" } }]);
  expect(existsSync(join(data, "plugins/pi/conversations"))).toBeFalse();
  expect(existsSync(join(root, "backup/data/plugins/pi/conversations/one"))).toBeTrue();
  // The links of a flow are made again when it starts, so nobody needs to know about them.
  expect(notes).toEqual([expect.stringMatching(/old sessions were left out, which were 2/), expect.stringMatching(/house\/worker#events\.heard to plugin-basic\/new-1#calls\.send was left out/)]);
});

test("a node that was a session is a harness, and a person is told what the harness does not have", async () => {
  const flow = {
    nodes: {
      agent: { create: "Agent@1", ins: { harness: "plugin-pi/harness", instructions: "Be short" }, shown: ["harness"] },
      talk: { create: "pi.Session@1", ins: { thinking: "low" }, shown: ["thinking", "outs.problem", "outs.speed", "outs.messages"] },
      other: { create: "basic.Session@1", ins: { keep: true }, shown: ["keep"] },
      isBroken: { create: "logic.Equals@1", ins: { b: "failed" } },
      log: { create: "logic.Log@1" },
    },
    links: {
      who: { from: "agent.agent", to: "talk.agent" },
      state: { from: "talk.state", to: "isBroken.a" },
      problem: { from: "talk.problem", to: "log.input" },
      uses: { from: "talk.uses", to: "log.input" },
    },
  };
  const notes = await run({ objects: [object("flow/evening", "Flow@1")], values: { "flow/evening": { "ins.draft": flow } } }, 6);
  expect(readNew().values["flow/evening"]["ins.draft"]).toEqual({
    nodes: {
      agent: { create: "Agent@1", ins: { harnessType: "pi.Harness", instructions: "Be short" }, shown: ["harnessType"] },
      talk: { create: "pi.Harness@1", ins: {}, shown: ["outs.error", "outs.speed"] },
      other: { create: "basic.Harness@1", ins: {} },
      isBroken: { create: "logic.Equals@1", ins: { b: "error" } },
      log: { create: "logic.Log@1" },
    },
    links: {
      who: { from: "agent.agent", to: "talk.agent" },
      state: { from: "talk.status", to: "isBroken.a" },
      problem: { from: "talk.error", to: "log.input" },
      uses: { from: "talk.uses", to: "log.input" },
    },
  });
  expect(notes).toEqual([expect.stringMatching(/node talk, with a value for thinking/), expect.stringMatching(/node other, with a value for keep/), expect.stringMatching(/link with talk\.uses/)]);
});

test("agents, rules of the session manager, tool calls and what refers to a node have the new names", async () => {
  const notes = await run({
    objects: [object("chat/one", "Agent@1"), object("chat/two", "Agent@1"), object("plugin-chat/sessions", "SessionManager@1"), object("mcp/claude", "McpClient@1"), object("dashboard/hall", "Dashboard@1"), object("recorder/main", "Recorder@1"), NODE],
    values: {
      "chat/one": { "ins.harness": "plugin-basic/harness", "ins.accessRules": { all: { select: {}, access: "use" } } },
      "chat/two": { "ins.harness": null },
      "plugin-chat/sessions": { "ins.keepDays": 5, "ins.rules": { pi: { select: { harness: "plugin-pi", node: "" }, keepDays: 7 }, flows: { select: { startedBy: "flow" }, keepDays: 2 } } },
      "mcp/claude": { "outs.uses": { a: { title: "Find", state: "done", input: "failed" }, b: { title: "Use", state: "failed" } } },
      "dashboard/hall": { "ins.content": { tiles: { talk: { kind: "value", object: BASIC, port: "outs.state" } } } },
      "recorder/main": { "ins.rules": { talk: { select: { type: "Session", port: "outs.state" } } } },
    },
    history: [[BASIC, "outs.state", "idle", "failed"], ["house/worker", "outs.status", "failed"]],
  }, 6);
  const { values, history } = readNew();
  expect(values).toEqual({
    "chat/one": { "ins.harnessType": "basic.Harness", "ins.accessRules": { all: { select: {}, access: "use" } } },
    "chat/two": { "ins.harnessType": null },
    "plugin-chat/sessions": { "ins.keepDays": 5, "ins.rules": { pi: { select: { harnessType: "pi.Harness", node: "" }, keepDays: 7 }, flows: { select: { startedBy: "flow" }, keepDays: 2 } } },
    "mcp/claude": { "outs.toolCalls": { a: { title: "Find", status: "done", input: "failed" }, b: { title: "Use", status: "error" } } },
    // The node gets the same id again.
    "dashboard/hall": { "ins.content": { tiles: { talk: { kind: "value", object: BASIC, port: "outs.status" } } } },
    "recorder/main": { "ins.rules": { talk: { select: { type: "Harness", port: "outs.status" } } } },
  });
  expect(history).toEqual([[BASIC, "outs.status", "idle"], [BASIC, "outs.status", "error"], ["house/worker", "outs.status", "failed"]]);
  expect(notes).toEqual([]);
});

test("the plugins that run and list sessions get what they need, and nobody else gets more", async () => {
  const permissions = {
    basic: { ...NEW_NONE, share: ["basic.*", "Session", "Harness"], read: ["Agent", "ModelProvider"], use: ["ModelProvider"] },
    pi: { ...NEW_NONE, share: ["pi.*", "Session", "Harness", "Skill"], read: ["*"], use: ["ModelProvider"], act: ["*"] },
    chat: { ...NEW_NONE, share: ["Agent", "SessionManager"], read: ["Harness", "Agent", "Session", "McpClient"], use: ["Session"], create: ["Session"], act: ["Session"], system: true },
    cameras: { ...NEW_NONE, share: ["cameras.*"] },
  };
  const row = (uid: string, permissions: Row) => ({ uid, name: uid, permissions, answered: permissions });
  const notes = await run({
    devices: [row("plugin-basic", permissions.basic), row("tablet", { ...NEW_NONE, use: ["Session", "Lamp"], read: ["*"] })],
    approvals: Object.fromEntries(Object.entries(permissions).map(([id, permissions]) => [id, { permissions, isNew: false }])),
  }, 6);
  const basic = { ...NEW_NONE, share: ["basic.*", "Harness"], read: ["Agent", "ModelProvider", "Session", "SessionManager"], use: ["ModelProvider", "SessionManager"] };
  const { clients } = readNew();
  expect(clients.map(({ permissions }) => permissions)).toEqual([basic, { ...NEW_NONE, use: ["Harness", "Session", "Lamp"], read: ["*"] }]);
  expect(clients[0].answered).toEqual(basic);
  const approved = JSON.parse(readFileSync(join(data, "plugins.json"), "utf8"));
  expect(approved).toEqual({
    basic: { permissions: basic, isNew: false },
    pi: { permissions: { ...NEW_NONE, share: ["pi.*", "Harness", "Skill"], read: ["*"], use: ["ModelProvider", "SessionManager"], act: ["*"] }, isNew: false },
    chat: { permissions: { ...NEW_NONE, share: ["Agent", "SessionManager", "Session"], read: ["Harness", "Agent", "Session", "McpClient"], use: ["Harness", "Session"], create: ["Harness"], act: ["Harness"], system: true }, isNew: false },
    cameras: { permissions: permissions.cameras, isNew: false },
  });
  expect(notes).toEqual(["basic", "pi", "chat"].map((id) => expect.stringContaining(`The plugin ${id} got the permissions`)));
  // What was converted covers what each plugin asks for now. The lists here only have a part of the other types.
  for (const [id, folder] of [["basic", "apps/basic"], ["pi", "connectors/pi"], ["chat", "apps/chat"]] as const) {
    const { mixion } = JSON.parse(readFileSync(join(import.meta.dir, "../../..", folder, "package.json"), "utf8"));
    for (const [action, types] of Object.entries(mixion.permissions as Record<string, unknown>)) {
      if (!Array.isArray(types)) continue;
      const wanted = types.filter((type) => /^(Harness|Session|SessionManager)$/.test(type));
      expect({ id, action, missing: wanted.filter((type) => !(approved[id].permissions[action] as string[]).includes(type)) }).toEqual({ id, action, missing: [] });
    }
  }
});

test("a file with a flow from version 2 gets a harness instead of a session", () => {
  const { file, notes } = convertFlowFile({ mixion: "flow", version: 2, name: "Talk", draft: { nodes: { talk: { create: "basic.Session@1" }, log: { create: "logic.Log@1" } }, links: { a: { from: "talk.state", to: "log.input" } } }, devices: {}, plugins: [], code: {} });
  expect(file).toMatchObject({ version: 3, draft: { nodes: { talk: { create: "basic.Harness@1" } }, links: { a: { from: "talk.status" } } } });
  expect(notes).toEqual([]);
});

test("a hub starts with what was converted, and a second conversion changes nothing", async () => {
  writeOld({ objects: [EAR, WORKER], links: [link("audio/ear#events.heard", "house/worker#calls.ask")] });
  expect(() => startHub({ port: 0, file: join(data, "hub.sqlite") })).toThrow("bun mixion convert");
  const first = await convert({ root, data, backup: join(root, "backup") });
  expect(first).toMatchObject({ isChanged: true, notes: [], old: expect.stringContaining("data-before-") });
  const hub = startHub({ port: 0, file: join(data, "hub.sqlite") });
  await hub.stop();
  const before = readNew();
  expect(await convert({ root, data, backup: join(root, "again") })).toMatchObject({ isChanged: false, notes: [] });
  expect(existsSync(join(root, "again"))).toBeFalse();
  expect(readNew()).toEqual(before);
});

test("the data folder is only replaced when everything has been converted", async () => {
  writeOld({ objects: [EAR] });
  const hub = new Database(join(data, "hub.sqlite"));
  hub.run("INSERT INTO links VALUES (1, 'not JSON')");
  hub.close();
  writeFileSync(join(data, "mark"), "kept");
  await expect(convert({ root, data, backup: join(root, "backup") })).rejects.toThrow("Nothing was changed");
  expect(readFileSync(join(data, "mark"), "utf8")).toBe("kept");
  const same = new Database(join(data, "hub.sqlite"));
  expect(same.query("PRAGMA user_version").get()).toEqual({ user_version: 5 });
  same.close();
  expect(readdirSync(root).sort()).toEqual(["backup", "data"]);
});

test("the backup from before can be tried and restored, and the hub then refuses it again", async () => {
  writeOld({ objects: [EAR], links: [link("gone/x#events.heard", "audio/ear#ins.audio")] });
  const backup = join(root, "backup");
  await backUp({ root, data, folder: backup });
  const files = () => readdirSync(backup, { recursive: true }).sort();
  const before = files();
  const tried = await tryConvert(backup);
  expect(tried).toMatchObject({ isChanged: true, notes: [expect.stringContaining("gone/x#events.heard")] });
  expect(files()).toEqual(before);
  await expect(tryConvert(data)).rejects.toThrow("not a backup");

  await convert({ root, data, backup: join(root, "second") });
  await restore({ root, data, folder: backup, replace: true });
  expect(() => startHub({ port: 0, file: join(data, "hub.sqlite") })).toThrow("bun mixion convert");
});

test("MiXion must be stopped, and there must be something to convert", async () => {
  await expect(convert({ root, data: join(root, "nothing"), backup: join(root, "b") })).rejects.toThrow("nothing to convert");
  writeOld({});
  const server = Bun.serve({ port: 0, fetch: () => new Response() });
  await expect(convert({ root, data, backup: join(root, "b"), ports: [server.port!] })).rejects.toThrow("Stop it first");
  await server.stop(true);
});
