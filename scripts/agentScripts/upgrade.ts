// Uses the data folder that old-data.ts made, after `bun mixion convert` has converted it. upgrade.mjs runs
// this file in the version that is here. The facts from old-data.ts are in FACTS, and each check is printed.
import { createHub, type Hub } from "../../packages/sdk/src";
import { memoryKey } from "../../packages/sdk/src/keys";

type Anything = any;
const { MIXION_URL: url = "", FACTS = "{}", MCP_PORT = "7496" } = process.env;
const facts = JSON.parse(FACTS);

const warnings: string[] = [];
/** With the key that the client had in the earlier version. */
function connect(uid: string, name: string, wants = {}): Hub {
  const keys = memoryKey();
  keys.set(facts.keys[uid]);
  return createHub({ url, uid, name, wants, keys, onWarning: (text) => void warnings.push(text) });
}
async function until<T>(what: string, look: () => T | Promise<T>, withinMs = 20_000): Promise<NonNullable<T>> {
  const end = Date.now() + withinMs;
  while (true) {
    const found = await look();
    if (found) return found as NonNullable<T>;
    if (Date.now() > end) throw new Error(`This did not happen: ${what}`);
    await Bun.sleep(100);
  }
}
const admin = connect("old-admin", "The old administrator");
await until("the administrator is known", () => admin.status === "online");
const found = admin.discover("*", { internal: true });
await found.ready;
const online = (id: string) => found.objects.find((object) => object.id === id && object.online);
const object = async (id: string): Promise<Anything> => {
  await until(`${id} is online`, () => online(id));
  return admin.object(id);
};
/** The value of an output, after the first that is not `undefined`. */
const read = async (id: string, port: string): Promise<Anything> => ((await object(id)) as Anything).port(port).get();
const links: Anything = {};
admin.links.watch((link) => void (links[link.id] = link));

/** Runs a check, and goes on with the next one if it fails. */
async function check(what: string, run: () => Promise<unknown>): Promise<void> {
  try {
    const told = await run();
    console.log("ok  ", what, told === undefined ? "" : `: ${JSON.stringify(told)}`);
  } catch (error) {
    process.exitCode = 1;
    console.log("FAILED", what, (error as Error).message);
  }
}
function equal(what: string, value: unknown, expected: unknown): void {
  if (!Bun.deepEquals(value, expected)) throw new Error(`${what} is ${JSON.stringify(value)}, and not ${JSON.stringify(expected)}`);
}

const house = connect("old-house", "The old house", { share: ["Lamp", "example.*"], use: ["Lamp"], read: ["Lamp"] });
let lamp: Anything;
await check("the client is still approved, with the permissions that it was given", async () => {
  await until("the house is approved", () => house.status === "online");
  lamp = await house.share("Lamp@1", { key: "lamp", name: "Old lamp", labels: { room: "Hall" } });
  const { permissions } = (await read("hub/clients", "outs.clients"))["old-house"];
  equal("use", permissions.use, []);
  equal("read", permissions.read, ["Lamp"]);
  return permissions;
});
await check("a type with the old names, from somebody else, is as it was", async () => {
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
});
await check("all plugins are still approved, and run", async () => {
  const programs = async () => Object.entries((await read("host/host", "outs.plugins")) ?? {}).map(([id, { program }]: Anything) => [id, program]);
  // A plugin that has not been approved here was not approved in the earlier version either.
  const approved = ["homeassistant", "sherpa", "cameras", "mcp", "models", "pi", "chat", "flow", "recorder"];
  await until("the plugins run", async () => {
    const all = Object.fromEntries(await programs());
    return approved.every((id) => ["running", "unconfigured", "none"].includes(all[id]));
  }).catch(async (error) => {
    throw new Error(`${error.message}: ${JSON.stringify(await programs())}`);
  });
  return Object.fromEntries(await programs());
});
await check("the flow runs, with the function and the script", async () => {
  // Version 1 of the node Tool is gone, and a person must choose the new one (DESIGN 14.7). The rest of the flow runs.
  await until("the flow runs, and has an error", async () => (await read(facts.flow, "outs.status")) === "error");
  await until("only the tool has an error", async () => Object.keys(await read(facts.flow, "outs.errors")).sort().join() === "draft.nodes.tool,nodes.tool").catch(async () => {
    throw new Error(`errors: ${JSON.stringify(await read(facts.flow, "outs.errors"))}`);
  });
  const { nodes, links } = await read(facts.flow, "outs.active");
  const node = (name: string) => found.objects.find(({ id }) => id.endsWith(`everything.${name}`))?.id ?? "";
  equal("the function", await read(node("double"), "outs.output"), 6);
  equal("what a status is compared with", nodes.isCleanerFailed.ins.b, "error");
  equal("what the status of a harness is compared with", nodes.isFailed.ins.b, "error");
  equal("what was a session", nodes.conversation.create, "basic.Harness@1");
  equal("the status of the harness", await read(node("conversation"), "outs.status"), "idle");
  equal("what another state is compared with", nodes.isWorkerFailed.ins.b, "failed");
  await until("the state of the other type reaches its node", async () => (await read(node("isWorkerFailed"), "outs.output")) === true);
  return links;
});
await check("the draft and the earlier versions can be used", async () => {
  const flow = await object(facts.flow);
  await flow.ins.draft.patch({ nodes: { tool: { create: "ai.Tool@2" } } });
  await flow.calls.deploy({});
  await until("the flow runs again", async () => (await read(facts.flow, "outs.status")) === "running");
  equal("errors", await read(facts.flow, "outs.errors"), {});
  const doorbell = await object("plugin-flow/doorbell");
  await doorbell.calls.deploy({}).catch((error: Error) => {
    // Its objects are not there, which is told by the names that the flow has now.
    if (/type|port|output|input/.test(error.message) && !/There is no object/.test(error.message)) throw error;
  });
});
await check("the links outside flows work", async () => {
  await until("the links are there", () => Object.values(links).length > 5);
  const own = Object.values(links).filter(({ to }: Anything) => /own-/.test(to)) as Anything[];
  equal("the links", own.map(({ from, to }) => `${from} → ${to}`).sort(), [
    `${facts.ear}#events.transcribed → plugin-chat/own-asker#calls.ask`,
    `${facts.worker}#outs.problem → plugin-flow/own-log#ins.input`,
  ].sort());
  const wrong = (Object.values(links) as Anything[]).filter(({ problem }) => problem);
  if (wrong.length > 0) throw new Error(JSON.stringify(wrong.map(({ from, to, problem }) => [from, to, problem.message])));
});
await check("the agent has its instructions, language model, access rules and permissions", async () => {
  equal("harnessType", await read(facts.agent, "ins.harnessType"), "pi.Harness");
  equal("languageModel", (await read(facts.agent, "ins.languageModel")).name, "tester");
  equal("accessRules", Object.values(await read(facts.agent, "ins.accessRules")).map(({ access }: Anything) => access).sort(), ["ask", "read"]);
  const { permissions } = (await read("hub/clients", "outs.agents"))[facts.agent];
  equal("use", permissions.use, ["Lamp"]);
});
await check("the old sessions are gone, and the rules of the session manager are not", async () => {
  const left = found.objects.filter(({ id }) => [facts.session, facts.broken].includes(id));
  equal("the old sessions", left.map(({ id }) => id), []);
  equal("the sessions in the list", Object.keys(await read("plugin-chat/sessions", "outs.sessions")), []);
  equal("the rules", await read("plugin-chat/sessions", "ins.rules"), { flows: { select: { startedBy: "flow" }, keepDays: 7, keepLast: 2 } });
});
await check("the agent has a new session, and remembers it", async () => {
  const manager = await object("plugin-chat/sessions");
  // The plugin runs a little before it offers its harness type.
  const { session, harness } = await until("Pi offers its harness type", () => manager.calls.start({ agent: facts.agent, text: "First question" }).catch(() => null));
  await until("it answers", async () => /1 questions/.test(await read(harness, "outs.answer")));
  await (await object(harness)).calls.send({ text: "Second question" });
  await until("the model has seen both questions", async () => /2 questions/.test(await read(harness, "outs.answer")));
  console.log(`session: ${session}`);
});
await check("the MCP client uses its old token", async () => {
  const ask = async (method: string, params = {}, session = "") => {
    const response = await fetch(`http://127.0.0.1:${MCP_PORT}/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${facts.token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(session && { "mcp-session-id": session }),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${response.status}: ${text}`);
    const { result, error } = JSON.parse(text.startsWith("{") ? text : /^data: (\{.*)$/m.exec(text)![1]!);
    if (error) throw new Error(error.message);
    return { result, session: response.headers.get("mcp-session-id") ?? "" };
  };
  const { session } = await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  const { result } = await ask("tools/list", {}, session);
  const { result: lamps } = await ask("tools/call", { name: "mixion_find", arguments: { words: "lamp" } }, session);
  if (!JSON.stringify(lamps).includes(facts.lamp)) throw new Error(`It did not find the lamp: ${JSON.stringify(lamps)}`);
  return result.tools.map(({ name }: Anything) => name);
});
await check("the group has its scene", async () => {
  lamp.outs.brightness.set(55);
  const scenes = JSON.stringify(await read(facts.group, "outs.scenes"));
  if (!scenes.includes("Evening")) throw new Error(`The scenes are ${scenes}`);
});
await check("the voice is there", async () => {
  await object(facts.voice);
});
await check("the dashboard shows the ports by their new names", async () => {
  const { tiles } = await read(facts.dashboard, "ins.content");
  equal("the status", tiles.state.port, "outs.status");
  equal("a port of another type", tiles.worker.port, "outs.problem");
  equal("a graph", tiles.graph.ports, [`${facts.lamp}#outs.brightness`, `${facts.ear}#outs.error`]);
});
await check("the history goes on", async () => {
  const { entries } = await (admin.object(facts.lamp) as Anything).outs.brightness.history({ last: 50 });
  const values = entries.map(({ value }: Anything) => value);
  for (const value of [10, 20, 30]) if (!values.includes(value)) throw new Error(`${value} is not in ${values}`);
  const { entries: errors } = await (admin.object(facts.flow) as Anything).outs.errors.history({ last: 50 });
  const { entries: others } = await (admin.object(facts.worker) as Anything).outs.problem.history({ last: 50 });
  if (errors.length < 2 || others.length < 3) throw new Error(`Something is missing: ${JSON.stringify({ errors, others })}`);
  return { brightness: values, errors: errors.map(({ value }: Anything) => value), worker: others.map(({ value }: Anything) => value) };
});
await check("nobody has complained", async () => equal("the warnings", warnings, []));
process.exit();
