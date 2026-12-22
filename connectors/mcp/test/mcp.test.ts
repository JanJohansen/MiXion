// Programs outside MiXion, with the official client for MCP.

import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Broker } from "@mixion/core";
import { createHub } from "@mixion/sdk";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { startConnector } from "../connector";

const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

async function until(condition: () => unknown): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (await condition()) return;
    await Bun.sleep(10);
  }
  throw new Error(`Did not happen in time: ${condition}`);
}

async function setUp() {
  const broker = new Broker({ onWarning: () => {} });
  const folder = mkdtempSync(join(tmpdir(), "mixion-mcp-"));
  closing.push(() => rmSync(folder, { recursive: true, force: true }));
  const connect = (uid: string) => {
    const hub = createHub({ broker, uid, onWarning: () => {} });
    closing.push(() => hub.close());
    return hub;
  };
  const begin = async (hub: ReturnType<typeof connect>) => {
    const connector = await startConnector(hub, { folder, port: 0, progressMs: 20 });
    closing.push(() => connector.stop());
    return connector;
  };
  const plugin = connect("plugin-mcp");
  const connector = await begin(plugin);
  const house = connect("house");
  const lamp = await house.share("Lamp@1", { key: "lamp", name: "Desk lamp", outs: { on: false } });
  lamp.ins.on.onChange((on) => lamp.outs.on.set(on));
  const user = connect("user");
  const make = async (name = "Laptop", ins = {}) => {
    const agent = await user.create("McpClient@1", { name, ins });
    const { token } = await agent.calls.newToken();
    return { agent, token };
  };
  return { folder, connector, begin, connect, plugin, lamp, user, make };
}

async function connectTo(url: string, token: string, mode: "legacy" | "auto" = "legacy") {
  const client = new Client({ name: "tester", version: "3" }, { versionNegotiation: { mode } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  closing.push(() => client.close());
  const use = async (name: string, args: Record<string, unknown>, options = {}) => {
    const { content, isError } = (await client.callTool({ name, arguments: args }, options)) as { content: { text: string }[]; isError?: boolean };
    return (isError ? "ERROR " : "") + content[0]!.text;
  };
  return { client, use };
}
const SET = { object: "house/lamp", name: "on", value: "True" };

for (const mode of ["legacy", "auto"] as const) {
  test(`a program reads from the start, and changes things when it may (${mode})`, async () => {
    const { connector, make, lamp } = await setUp();
    const { agent, token } = await make();
    const { client, use } = await connectTo(connector.url, token, mode);
    expect(client.getInstructions()).toContain("connected to a home");
    const { tools } = await client.listTools();
    expect(tools.map(({ name, annotations }) => `${name} ${annotations?.readOnlyHint}`)).toEqual([
      "mixion_find true", "mixion_read true", "mixion_set false", "mixion_call false",
    ]);
    expect(await use("mixion_find", { words: "desk" })).toContain("house/lamp");
    expect(await use("mixion_set", SET)).toStartWith("ERROR You may not change anything");
    expect(lamp.outs.on.value).toBe(false);

    // Without connecting again.
    await agent.ins.accessRules.set({ all: { access: "use" } });
    expect(await use("mixion_set", SET)).toStartWith("Done.");
    expect(lamp.outs.on.value).toBe(true);
    await agent.ins.accessRules.set({});
    expect(await use("mixion_find", {})).toStartWith("ERROR You may not use anything");

    expect(await agent.outs.program.get()).toBe("tester 3");
    const calls = Object.values((await agent.outs.toolCalls.get())!);
    expect(calls.map(({ title, status, isChange }) => `${title} ${status} ${isChange}`)).toEqual([
      "Look for desk done false",
      'Set Desk lamp: on = "True" error true',
      'Set Desk lamp: on = "True" done true',
      "Look for everything error false",
    ]);
  });
}

test("a person is asked, while the program hears that it must wait", async () => {
  const { connector, make, lamp } = await setUp();
  const { agent, token } = await make("Laptop", { accessRules: { all: { access: "ask" } } });
  const { use } = await connectTo(connector.url, token);
  const requests = async () => Object.entries((await agent.outs.requests.get()) ?? {});
  let heard = 0;
  // It would give up after half a second. A shorter time than that can pass by itself on a busy computer.
  const setting = use("mixion_set", SET, { timeout: 500, resetTimeoutOnProgress: true, onprogress: () => heard++ });
  await until(async () => (await requests()).length === 1);
  await Bun.sleep(800);
  expect(heard).toBeGreaterThan(5);
  expect(lamp.outs.on.value).toBe(false);
  const [id, { title }] = (await requests())[0]!;
  expect(title).toBe("Set Desk lamp: on = true?");
  await agent.calls.reply({ request: id, answer: "Yes" });
  expect(await setting).toStartWith("Done.");
  expect(lamp.outs.on.value).toBe(true);
  expect(await requests()).toEqual([]);

  const refused = use("mixion_set", { ...SET, value: false });
  await until(async () => (await requests()).length === 1);
  await agent.calls.reply({ request: (await requests())[0]![0], answer: "No" });
  expect(await refused).toContain("ERROR A person said no");
  expect(lamp.outs.on.value).toBe(true);
});

test("when a program gives up, nobody is asked any more and nothing is done", async () => {
  const { connector, make, lamp } = await setUp();
  const { agent, token } = await make("Laptop", { accessRules: { all: { access: "ask" } } });
  const count = async () => Object.keys((await agent.outs.requests.get()) ?? {}).length;
  for (const mode of ["legacy", "auto"] as const) {
    const { use } = await connectTo(connector.url, token, mode);
    const stop = new AbortController();
    const setting = use("mixion_set", SET, { signal: stop.signal }).catch(() => "stopped");
    await until(async () => (await count()) === 1);
    stop.abort();
    expect(await setting).toBe("stopped");
    await until(async () => (await count()) === 0);
  }
  // A new token also ends what was begun with the old one.
  const { use } = await connectTo(connector.url, token);
  const setting = use("mixion_set", SET);
  await until(async () => (await count()) === 1);
  await agent.calls.newToken();
  expect(await setting).toStartWith("ERROR");
  expect(lamp.outs.on.value).toBe(false);
});

test("only the latest token of an agent that is there can be used, and only its hash is kept", async () => {
  const { connector, make, user, folder } = await setUp();
  const { agent, token } = await make();
  const ask = (headers: Record<string, string>, path = "/mcp") =>
    fetch(connector.url.replace("/mcp", path), { method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}" }).then(({ status }) => status);
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
  expect([await ask({}), await ask(bearer("")), await ask(bearer("x")), await ask(bearer(`${token}x`))]).toEqual([401, 401, 401, 401]);
  expect(await ask(bearer(token))).not.toBe(401);
  expect(await ask(bearer(token), "/other")).toBe(404);
  // Web pages, also through a name that leads to this machine.
  expect(await ask({ ...bearer(token), origin: "https://evil.example" })).toBe(403);
  expect(await ask({ ...bearer(token), origin: "null" })).toBe(403);
  expect(await ask({ ...bearer(token), host: "evil.example" })).toBe(403);

  const { token: second } = await agent.calls.newToken();
  expect([await ask(bearer(token)), (await ask(bearer(second))) === 401]).toEqual([401, false]);
  const saved = readFileSync(join(folder, "tokens.json"), "utf8");
  expect(saved).not.toContain(second.slice(7));
  expect(JSON.stringify(await Promise.all(Object.values(agent.outs).map((out: any) => out.get?.())))).not.toContain(second);

  await user.removeObject(agent.id);
  await until(async () => (await ask(bearer(second))) === 401);
  expect(readFileSync(join(folder, "tokens.json"), "utf8")).toBe("{}");
});

test("an MCP client cannot use itself, its rules or other agents", async () => {
  const { connector, make } = await setUp();
  const { agent, token } = await make("Laptop", { accessRules: { all: { access: "ask" } } });
  const { use } = await connectTo(connector.url, token);
  expect(await use("mixion_find", { words: "laptop" })).toStartWith("Nothing was found");
  expect(await use("mixion_set", { object: agent.id, name: "accessRules", value: { all: { access: "use" } } })).toContain("There is no object");
  expect(await use("mixion_call", { object: agent.id, name: "newToken" })).toContain("There is no object");
});

test("what was only read is forgotten before what was changed", async () => {
  const { connector, make } = await setUp();
  const { agent, token } = await make("Laptop", { accessRules: { all: { access: "use" } } });
  const { use } = await connectTo(connector.url, token);
  await use("mixion_set", SET);
  for (let i = 0; i < 105; i++) await use("mixion_read", { object: "house/lamp" });
  const calls = Object.values((await agent.outs.toolCalls.get())!);
  expect(calls).toHaveLength(100);
  expect(calls[0]!.title).toContain("Set Desk lamp");
});

test("the token still works after a restart, and what was being done has failed", async () => {
  const { connector, begin, make, plugin, connect } = await setUp();
  const { agent, token } = await make("Laptop", { accessRules: { all: { access: "ask" } } });
  const { use } = await connectTo(connector.url, token);
  const setting = use("mixion_set", SET).catch(() => "lost");
  await until(async () => Object.keys((await agent.outs.requests.get()) ?? {}).length === 1);
  // As when it crashes: the objects stay with the hub, which keeps what they were.
  await connector.stop();
  plugin.close();
  expect(await setting).toMatch(/lost|ERROR/);

  const again = await begin(connect("plugin-mcp"));
  const second = await connectTo(again.url, token);
  expect(await second.use("mixion_find", { words: "desk" })).toContain("house/lamp");
  expect(await agent.outs.requests.get()).toEqual({});
  expect(Object.values((await agent.outs.toolCalls.get())!).map(({ status, output }) => `${status} ${output}`.slice(0, 27))).toEqual([
    "error MiXion was restarted",
    expect.stringContaining("done"),
  ]);
});

test("a flow is a tool with its own name, as long as it runs", async () => {
  const { connector, connect, make } = await setUp();
  const { agent, token } = await make("Laptop", { accessRules: { all: { access: "use" } } });
  const { client, use } = await connectTo(connector.url, token);
  const names = async () => (await client.listTools()).tools.map(({ name }) => name).filter((name) => name.startsWith("flow_"));
  expect(await names()).toEqual([]);
  const flow = connect("flow");
  const tool = await flow.share("Tool@1", { key: "house.tool", internal: true, ins: { name: "Good night" } });
  tool.calls.use.handle(({ text }) => {
    tool.events.finished.emit({ use: "1", text: `Slept ${text}` });
    return { use: "1" };
  });
  await until(async () => (await names()).length === 1);
  await until(async () => (await names())[0] === "flow_good_night");
  expect(await use("flow_good_night", { text: "well" })).toBe("Slept well");
  expect(Object.values((await agent.outs.toolCalls.get())!).map(({ title, isChange }) => [title, isChange])).toEqual([['Use Good night: "well"', true]]);
  await agent.ins.accessRules.set({ all: { access: "read" } });
  expect(await use("flow_good_night", {})).toStartWith("ERROR You may not change anything");
  flow.close();
  await until(async () => (await names()).length === 0);
  expect(await use("flow_good_night", {})).toStartWith("ERROR There is no tool");
});
