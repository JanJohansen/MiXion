// Pi itself, with a model provider that does what the test says.

import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Access, type AgentTool, type Content, contextOf, newId, type PersonRequest, type Picture, type SessionEntry, type Turn, type Work } from "@mixion/agent";
import { configState } from "../config";
import { mayRead, requestFor } from "../guard";
import { readForPi } from "../log";
import { pi } from "../pi";

const cleaning: (() => unknown)[] = [];
afterEach(async () => {
  for (const clean of cleaning.splice(0).reverse()) await clean();
});
function newFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "mixion-pi-"));
  cleaning.push(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return folder;
}

type Reply = { text?: string; thinking?: string; tool?: string; args?: object; error?: string; input?: number };
/** Answers each request with the next reply, and remembers what it was asked. */
function serve(replies: Reply[]) {
  const requests: any[] = [];
  const tokens: (string | null)[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      requests.push(await request.json());
      tokens.push(request.headers.get("authorization"));
      const { text, thinking, tool, args, error, input = 10 } = replies.shift() ?? { text: "Nothing more" };
      if (error) return Response.json({ error: { message: error } }, { status: 400 });
      const chunk = (delta: object, finish_reason: string | null = null) =>
        `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "small", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
      const call = { index: 0, id: `call_${requests.length}`, type: "function", function: { name: tool, arguments: JSON.stringify(args ?? {}) } };
      return new Response(
        [
          chunk({ role: "assistant", content: "" }),
          ...(thinking ? [chunk({ reasoning_content: thinking })] : []),
          ...(text ? [chunk({ content: text.slice(0, 3) }), chunk({ content: text.slice(3) })] : []),
          ...(tool ? [chunk({ tool_calls: [call] })] : []),
          chunk({}, tool ? "tool_calls" : "stop"),
          `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "small", choices: [], usage: { prompt_tokens: input, completion_tokens: 5 } })}\n\n`,
          "data: [DONE]\n\n",
        ].join(""),
        { headers: { "content-type": "text/event-stream" } },
      );
    },
  });
  cleaning.push(() => server.stop(true));
  return { requests, tokens, url: `http://127.0.0.1:${server.port}/v1` };
}

const lamp: AgentTool = {
  name: "mixion_set",
  description: "Change a value",
  parameters: { type: "object", properties: { on: { type: "boolean" } }, required: ["on"] },
  describe: () => "Set the lamp",
  run: async ({ on }) => `The lamp is ${on ? "on" : "off"}`,
};

function setUp(replies: Reply[], { folder = newFolder(), instructions = "Be kind" } = {}) {
  const server = serve(replies);
  const config = join(folder, "config");
  const program = pi({ folder, config, onWarning: (text) => told.push(`warning ${text}`) });
  const told: string[] = [];
  const asked: PersonRequest[] = [];
  const answers: string[] = [];
  const prompts: string[] = [];
  /** The session, which has everything that is needed to go on. */
  const entries: SessionEntry[] = [];
  const files = new Map<string, Picture>();
  const pictureOf = (name: string) => files.get(name) ?? null;
  const add = (turn: string, content: Content): string => {
    const id = newId();
    // As it is after it has been a line in a file.
    entries.push(JSON.parse(JSON.stringify({ id, time: Date.now(), turn: turn || id, ...content })));
    return id;
  };
  const open = () => {
    const definition = { name: "Helper", model: { provider: "x" }, instructions, thinking: "" };
    const session = program.open({ agent: "plugin-chat/helper", definition, entries: () => entries, pictureOf }) as Work;
    cleaning.push(() => session.close?.());
    return session;
  };
  const ask = async (session: Work, text: string, access: Partial<Access> = {}, rest: Partial<Turn> = {}) => {
    told.length = 0;
    let answer = "";
    let isSaved = true;
    const { pictures = [], isRetry = false } = rest;
    const names = pictures.map((picture, index) => (files.set(`${index}.png`, picture), `${index}.png`));
    const before = entries.findLast(({ message }) => message);
    const turn = isRetry ? add("", { retry: { message: before!.id } }) : add("", { message: { text, ...(names.length > 0 && { pictures: names }) } });
    const request = async (about: PersonRequest) => (asked.push(about), answers.shift() ?? "");
    let part = "";
    const complete = () => {
      if (part) add(turn, { answer: { text: part } });
      part = "";
    };
    await session.run({
      id: turn,
      text,
      pictures: [],
      pictureOf,
      thinking: "",
      entries: contextOf(entries),
      model: { url: server.url, format: "openai", name: "small", context: 100_000, images: true, thinking: [], token: "secret" },
      isRetry,
      access: { ownTools: "off", folder: "", tools: [], skills: [], ...access },
      answer: {
        text: (chunk) => void ((answer += chunk), (part += chunk)),
        thinking: (chunk) => void told.push(`thinking ${chunk}`),
        usage: ({ input, output }) => void told.push(`usage ${input} ${output}`),
        tool: (name, args) => {
          complete();
          isSaved = false;
          const toolCall = add(turn, { toolCall: { tool: name, title: name, arguments: args as never } });
          const end = (text: string, isError: boolean) => void add(turn, { toolResult: { toolCall, text, isError } });
          return {
            done: (text) => (end(text, false), void told.push(`${name}: ${text}`)),
            failed: (text) => (end(text, true), void told.push(`${name} failed: ${text}`)),
          };
        },
        systemPrompt: (text) => void prompts.push(text),
        summary: (text, firstKept) => void add(turn, { summary: { text, firstKept } }),
        data: (name, items) => void add(turn, { data: { [name]: [...items] } }),
      },
      allow: async ({ title, text, needsSystem }) => {
        if (!isSaved) throw new Error("The call was not in the session yet");
        if ((await request({ title, text, needsSystem })) !== "Yes") throw new Error("A person said no");
      },
      request,
      saved: async () => void (isSaved = true),
      signal: new AbortController().signal,
      ...rest,
    }).finally(complete);
    return answer;
  };
  return { ...server, folder, config, work: join(folder, "work", "plugin-chat_helper"), open, ask, told, asked, answers, prompts, entries, add, files };
}
const toolsIn = (request: any) => (request.tools ?? []).map((tool: any) => tool.function.name);
const systemIn = (request: any) => request.messages.filter(({ role }: any) => role === "system" || role === "developer").map(({ content }: any) => (typeof content === "string" ? content : content.map((part: any) => part.text).join(""))).join("\n");
const textsIn = (request: any) =>
  request.messages.filter(({ role }: any) => role === "user").map(({ content }: any) => (typeof content === "string" ? content : content.map((part: any) => part.text).join("")));

test("an agent uses MiXion's tools, and goes on after a restart", async () => {
  const { open, ask, requests, tokens, told, folder, prompts, entries } = setUp([
    { thinking: "Hmm", text: "I will try.", tool: "mixion_set", args: { on: "true" } },
    { text: "It is on." },
    { text: "The lamp." },
  ]);
  const session = open();
  expect(await ask(session, "Light, please", { tools: [lamp] })).toBe("I will try.It is on.");
  expect(told).toEqual(["thinking Hmm", "usage 10 5", "mixion_set: The lamp is on", "usage 10 5"]);
  // Without its own tools, it has only ours, and its instructions are the agent's.
  expect(toolsIn(requests[0])).toEqual(["mixion_set"]);
  expect(systemIn(requests[0])).toContain("Be kind");
  expect(systemIn(requests[0])).toContain("connected to a home");
  expect(systemIn(requests[0])).not.toContain("files and commands");
  expect(tokens[0]).toBe("Bearer secret");
  session.close!();

  expect(await ask(open(), "What did I ask about?", { tools: [lamp] })).toBe("The lamp.");
  expect(textsIn(requests[2])).toEqual(["Light, please", "What did I ask about?"]);
  // It keeps nothing itself, and gives the model the same as if it had not been restarted.
  expect(readdirSync(folder, { recursive: true }).filter((name) => String(name).endsWith(".jsonl"))).toEqual([]);
  expect(requests[2].messages.slice(1, 5).map(({ role }: any) => role)).toEqual(["user", "assistant", "tool", "assistant"]);
  expect(requests[2].messages.slice(0, 4)).toEqual(requests[1].messages.slice(0, 4));
  expect(prompts[0]).toContain("Be kind");
  expect(entries.filter(({ data }) => data).length).toBeGreaterThan(0);
});

test("it asks before it uses files and commands, and a no is told to the model", async () => {
  const { open, ask, requests, asked, answers, work, told } = setUp([
    { tool: "write", args: { path: "note.txt", content: "hello" } },
    { tool: "write", args: { path: "note.txt", content: "hello" } },
    { tool: "read", args: { path: "note.txt" } },
    { text: "Done" },
  ]);
  answers.push("No", "Yes");
  expect(await ask(open(), "Write a note", { ownTools: "ask" })).toBe("Done");
  expect(asked).toEqual([
    { title: "Write note.txt?", text: "hello", needsSystem: true },
    { title: "Write note.txt?", text: "hello", needsSystem: true },
  ]);
  expect(told.filter((text) => !text.startsWith("usage"))).toEqual([
    "Write note.txt failed: A person said no",
    expect.stringContaining("Write note.txt: "),
    "Read note.txt: hello",
  ]);
  expect(readFileSync(join(work, "note.txt"), "utf8")).toBe("hello");
  expect(toolsIn(requests[0])).toEqual(expect.arrayContaining(["read", "bash", "edit", "write", "pi_check_config"]));
  expect(systemIn(requests[0])).toContain("extend yourself");
  // What is in the folders above belongs to MiXion.
  expect(systemIn(requests[0])).not.toContain("project_instructions");
});

test("when it is trusted, it does not ask, and a chosen folder is used", async () => {
  const folder = newFolder();
  const { open, ask, asked } = setUp([{ tool: "write", args: { path: "a/b.txt", content: "x" } }, { text: "Done" }]);
  await ask(open(), "Write", { ownTools: "on", folder });
  expect(asked).toEqual([]);
  expect(readFileSync(join(folder, "a/b.txt"), "utf8")).toBe("x");
});

test("a retry forgets the first try, also when Pi never got the message", async () => {
  const { open, ask, requests, add } = setUp([{ text: "one" }, { error: "out of memory" }, { text: "two" }, { text: "three" }]);
  const session = open();
  await ask(session, "First");
  await expect(ask(session, "Second")).rejects.toThrow("out of memory");
  expect(await ask(session, "Second", {}, { isRetry: true })).toBe("two");
  expect(textsIn(requests[2])).toEqual(["First", "Second"]);
  // The model provider was away, so the first try never came to Pi.
  add("", { message: { text: "Third" } });
  expect(await ask(session, "Third", {}, { isRetry: true })).toBe("three");
  expect(textsIn(requests[3])).toEqual(["First", "Second", "Third"]);
  expect(requests[3].messages.filter(({ role }: any) => role === "assistant")).toHaveLength(2);
});

test("pictures and the level of thinking reach the model, and a retry does not double them", async () => {
  const { open, ask, requests, entries, files } = setUp([{ error: "out of memory" }, { text: "red" }, { text: "fine" }, { text: "usual" }, { text: "toggled" }]);
  const session = open();
  const pictures = [{ type: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" }];
  await expect(ask(session, "What is this?", {}, { pictures, thinking: "xhigh" })).rejects.toThrow("out of memory");
  expect(await ask(session, "What is this?", {}, { pictures, thinking: "xhigh", isRetry: true })).toBe("red");
  const partsIn = (request: any) => request.messages.filter(({ role }: any) => role === "user").flatMap(({ content }: any) => content);
  expect(partsIn(requests[1])).toEqual([
    { type: "text", text: "What is this?" },
    { type: "image_url", image_url: { url: `data:image/png;base64,${pictures[0]!.data}` } },
  ]);
  expect(requests.slice(0, 2).map((request) => request.reasoning_effort)).toEqual(["xhigh", "xhigh"]);
  expect(requests[1].messages[0].role).toBe("system"); // Many servers do not know "developer".
  // They are files in the session, and not a part of what Pi saves.
  expect(JSON.stringify(entries)).not.toContain(pictures[0]!.data);
  await ask(session, "Quickly", {}, { thinking: "off" });
  expect(requests[2].reasoning_effort).toBe("none");
  await ask(session, "As you like");
  expect(requests[3]).not.toHaveProperty("reasoning_effort");
  await ask(session, "Think", {}, { thinking: "on" });
  expect(requests[4].reasoning_effort).toBe("medium");
  expect(partsIn(requests[4])[1].image_url.url).toEndWith(pictures[0]!.data);

  // After a restart they come from the files, and one that is gone is told about.
  session.close!();
  await ask(open(), "Again");
  expect(partsIn(requests[5])[1].image_url.url).toEndWith(pictures[0]!.data);
  files.clear();
  await ask(open(), "Again");
  expect(partsIn(requests[6])[1].text).toContain("is gone");
});

test("an answer can be stopped while a person is asked", async () => {
  const { open, ask } = setUp([{ tool: "bash", args: { command: "echo hi" } }, { text: "Later" }]);
  const abort = new AbortController();
  const allow = () => new Promise<void>((_, reject) => abort.signal.addEventListener("abort", () => reject(new Error("stopped"))));
  const session = open();
  const asking = ask(session, "Run", { ownTools: "ask" }, { allow, signal: abort.signal }).catch(() => "stopped");
  await Bun.sleep(300);
  abort.abort();
  await asking;
  expect(await ask(session, "Again", { ownTools: "ask" })).toBe("Later");
});

test("a session goes from Pi to another harness type and back", async () => {
  const { open, ask, requests, add } = setUp([
    { text: "I will try.", tool: "mixion_set", args: { on: true } },
    { text: "It is on." },
    { text: "Tea" },
  ]);
  const session = open();
  await ask(session, "Light", { tools: [lamp] });
  session.close!();
  // What Basic does has only the common fields, and so does what an agent did with tools elsewhere.
  const turn = add("", { message: { text: "What do you drink?" } });
  add(turn, { answer: { text: "I will look." } });
  const toolCall = add(turn, { toolCall: { tool: "look", title: "Look", arguments: { where: "kitchen" } } });
  add(turn, { toolResult: { toolCall, text: "Tea" } });
  add(turn, { answer: { text: "Tea." } });
  add(add("", { message: { text: "Why?" } }), { error: "It failed" });

  expect(await ask(open(), "What was it?", { tools: [lamp] })).toBe("Tea");
  const { messages } = requests[2];
  const short = messages.slice(1).map(({ role, content, tool_calls: calls }: any) => {
    const text = typeof content === "string" ? content : (content ?? []).map(({ text }: any) => text).join("");
    return [role, text, ...(calls ?? []).map((call: any) => `${call.function.name} ${call.function.arguments}`)].filter(Boolean).join(": ");
  });
  expect(short).toEqual([
    "user: Light",
    'assistant: I will try.: mixion_set {"on":true}',
    "tool: The lamp is on",
    "assistant: It is on.",
    "user: What do you drink?",
    'assistant: I will look.: look {"where":"kitchen"}',
    "tool: Tea",
    "assistant: Tea.",
    "user: Why?",
    "user: What was it?",
  ]);
});

test("a long session is made shorter, and the session tells which entries the summary replaced", async () => {
  const long = "word ".repeat(1500);
  const { open, ask, url, entries } = setUp([{ text: long, input: 2000 }, { text: long, input: 4000 }, { text: long, input: 7000 }, ...Array(9).fill({ text: "In short: tea" })]);
  const model = { url, format: "openai" as const, name: "small", context: 8000, images: true, thinking: [], token: "secret" };
  const session = open();
  for (const text of ["one", "two", "three", "four", "five"]) await ask(session, text, {}, { model });
  const summary = entries.find(({ summary }) => summary)?.summary;
  expect(summary?.text).toContain("tea");
  const kept = entries.find(({ id }) => id === summary!.firstKept);
  expect(kept?.message).toBeDefined();
  // Pi goes on from its own summary after a restart.
  session.close!();
  const { entries: read } = readForPi(entries, "", () => null);
  expect(read.some(({ type }) => type === "compaction")).toBeTrue();
  expect(new Set(read.map(({ id }) => id)).size).toBe(read.length);
});

/** As Seppia says it. */
const FULL = "prompt has 32936 tokens; the model context is 32768";

test.each([8000, 0])("a session that has become larger than the context goes on, with a context of %d", async (context) => {
  // Fewer tokens than there are, so that Pi does not notice it by itself.
  const long = { text: "word ".repeat(12_000), input: 100 };
  const { open, ask, url, entries, requests } = setUp([long, long, { error: FULL }, ...Array(4).fill({ text: "In short: tea" })]);
  const model = { url, format: "openai" as const, name: "small", context, images: true, thinking: [], token: "secret" };
  const session = open();
  await ask(session, "one", {}, { model });
  await ask(session, "two", {}, { model });
  expect(await ask(session, "three", {}, { model })).toContain("tea");
  expect(entries.some(({ summary }) => summary)).toBeTrue();
  const size = (request: object) => JSON.stringify(request).length;
  expect(size(requests.at(-1))).toBeLessThan(size(requests[2]) * 0.6);
});

test("a session that cannot be made shorter ends the turn with the error", async () => {
  const long = { text: "word ".repeat(12_000), input: 100 };
  const { open, ask, url, requests } = setUp([long, long, { error: FULL }, ...Array(8).fill({ error: FULL })]);
  const model = { url, format: "openai" as const, name: "small", context: 8000, images: true, thinking: [], token: "secret" };
  const session = open();
  await ask(session, "one", {}, { model });
  await ask(session, "two", {}, { model });
  await expect(ask(session, "three", {}, { model })).rejects.toThrow("prompt has 32936 tokens");
  expect(requests.length).toBeGreaterThan(3);
});

test("an error after the session was made shorter ends the turn with that error", async () => {
  const long = { text: "word ".repeat(12_000), input: 100 };
  const summary = { text: "In short: tea" };
  const { open, ask, url, entries } = setUp([long, long, { error: FULL }, summary, summary, { error: "The model is broken" }]);
  const model = { url, format: "openai" as const, name: "small", context: 8000, images: true, thinking: [], token: "secret" };
  const session = open();
  await ask(session, "one", {}, { model });
  await ask(session, "two", {}, { model });
  await expect(ask(session, "three", {}, { model })).rejects.toThrow("The model is broken");
  expect(entries.some(({ summary }) => summary)).toBeTrue();
});

const TOOL = `import { Type } from "typebox";
export default function (pi) {
  pi.registerTool({
    name: "dice", label: "Dice", description: "Roll a dice", parameters: Type.Object({}),
    execute: async (_id, _args, _signal, _update, ctx) => {
      const sides = await ctx.ui.select("How many sides?", ["6", "20"]);
      return { content: [{ type: "text", text: sides + " sides" }], details: undefined };
    },
  });
}`;

test("it can extend itself, and the change is used from the next turn", async () => {
  const { open, ask, requests, config, answers, asked, told } = setUp([
    { text: "Hej" },
    { text: "Still here" },
    { tool: "dice" },
    { text: "Rolled" },
  ]);
  const session = open();
  mkdirSync(join(config, "extensions"), { recursive: true });
  const access = { ownTools: "on" as const };
  writeFileSync(join(config, "AGENTS.md"), "Always answer in Danish");
  await ask(session, "Hello", access);
  expect(systemIn(requests[0])).toContain("Always answer in Danish");
  expect(toolsIn(requests[0])).not.toContain("dice");

  // A mistake is told, and does not stop the session.
  writeFileSync(join(config, "extensions", "dice.ts"), "export default function ( {");
  expect(await ask(session, "Try it", access)).toBe("Still here");
  expect(told[0]).toContain("Read Pi's configuration again failed: ");
  expect(told[0]).toContain("dice.ts");

  writeFileSync(join(config, "extensions", "dice.ts"), TOOL);
  answers.push("20");
  expect(await ask(session, "Roll", access)).toBe("Rolled");
  expect(toolsIn(requests.at(-1))).toContain("dice");
  expect(asked).toEqual([{ title: "How many sides?", options: ["6", "20"], needsSystem: true }]);
  expect(told).toContain("dice: 20 sides");
});

test("the model can check the configuration", async () => {
  const { open, ask, config, told } = setUp([{ tool: "pi_check_config" }, { text: "ok" }, { tool: "pi_check_config" }, { text: "bad" }]);
  const session = open();
  await ask(session, "Check", { ownTools: "ask" });
  expect(told).toContainEqual(expect.stringContaining("pi_check_config: Everything can be read"));
  const wrong = join(config, "settings.json");
  writeFileSync(wrong, "{ wrong");
  await ask(session, "Check", { ownTools: "ask" });
  expect(told).toContainEqual(expect.stringMatching(/pi_check_config failed: .*settings/));
  expect(readFileSync(wrong, "utf8")).toBe("{ wrong");
});

test("what it may read without asking", () => {
  const folder = newFolder();
  const [cwd, config] = [join(folder, "work"), join(folder, "config")];
  for (const path of [cwd, config]) mkdirSync(path);
  const free = (tool: string, path?: string) => mayRead(tool, { ...(path !== undefined && { path }) }, cwd, config);
  expect([free("read", "a.txt"), free("ls"), free("grep"), free("read", join(config, "settings.json"))]).toEqual([true, true, true, true]);
  expect([free("read", "../hub.sqlite"), free("read", "~/.ssh/id"), free("read", "@../x"), free("ls", "..")]).toEqual([false, false, false, false]);
  expect([free("read", join(config, "auth.json")), free("grep", config), free("write", "a.txt"), free("bash")]).toEqual([false, false, false, false]);
  expect(requestFor("bash", { command: "x".repeat(20_005) }).text).toStartWith("(5 characters are left out");
  expect(requestFor("edit", { path: "a", edits: [{ oldText: "1\n2", newText: "3" }] }).text).toBe("- 1\n- 2\n+ 3");
});

test("only what Pi reads counts as a change of the configuration", () => {
  const config = newFolder();
  const before = configState(config);
  writeFileSync(join(config, "auth.json"), "{}");
  expect(configState(config)).toBe(before);
  mkdirSync(join(config, "skills", "tea"), { recursive: true });
  writeFileSync(join(config, "skills", "tea", "SKILL.md"), "x");
  expect(configState(config)).not.toBe(before);
});

/** A skill outside Pi's configuration, as the chat app has them. */
function newSkill(name: string, description: string): { name: string; folder: string } {
  const folder = join(newFolder(), name);
  mkdirSync(folder);
  writeFileSync(join(folder, "SKILL.md"), `---\nname: ${name}\ndescription: ${description}\n---\nUse two bags`);
  return { name, folder };
}

test("an agent without files can read its skills, and nothing else", async () => {
  const tea = newSkill("tea", "When somebody wants tea");
  const { open, ask, requests, told, asked, config, folder } = setUp([
    { tool: "read", args: { path: join(tea.folder, "SKILL.md") } },
    { tool: "read", args: { path: "../../config/settings.json" } },
    { text: "Two" },
    { text: "Again" },
    { text: "None" },
  ]);
  mkdirSync(join(config, "skills", "own"), { recursive: true });
  writeFileSync(join(config, "skills", "own", "SKILL.md"), "---\nname: own\ndescription: Of Pi\n---\nx");
  writeFileSync(join(config, "settings.json"), "{}");
  const session = open();
  expect(await ask(session, "Tea?", { tools: [lamp], skills: [tea] })).toBe("Two");
  expect(toolsIn(requests[0]).sort()).toEqual(["mixion_set", "read"]);
  expect(systemIn(requests[0])).toContain("When somebody wants tea");
  expect(systemIn(requests[0])).not.toContain("Of Pi");
  expect(told).toContainEqual(expect.stringContaining("Use two bags"));
  expect(told).toContainEqual(expect.stringContaining("failed: You may only read your skills"));
  expect(asked).toEqual([]);
  expect(folder).toBeString();

  // A change is used from the next turn, and so is a skill that is taken away.
  writeFileSync(join(tea.folder, "SKILL.md"), "---\nname: tea\ndescription: When somebody is thirsty\n---\nx");
  await ask(session, "More?", { tools: [lamp], skills: [tea] });
  expect(systemIn(requests[3])).toContain("When somebody is thirsty");
  await ask(session, "More?", { tools: [lamp] });
  expect(systemIn(requests[4])).not.toContain("thirsty");
  expect(toolsIn(requests[4])).toEqual(["mixion_set"]);
});

test("an agent with files has Pi's own skills too, and looks in folders without asking", async () => {
  const tea = newSkill("tea", "When somebody wants tea");
  const { open, ask, requests, told, asked, config } = setUp([
    { tool: "ls", args: { path: tea.folder } },
    { tool: "ls", args: { path: "." } },
    { text: "ok" },
    { text: "ok" },
  ]);
  const own = join(config, "skills", "own");
  mkdirSync(own, { recursive: true });
  writeFileSync(join(own, "SKILL.md"), "---\nname: own\ndescription: Of Pi\n---\nx");
  const session = open();
  // One that Pi has anyway can also have been chosen.
  const access = { ownTools: "ask" as const, skills: [tea, { name: "own", folder: own }] };
  await ask(session, "Look", access);
  expect(systemIn(requests[0])).toContain("When somebody wants tea");
  expect(systemIn(requests[0]).split("Of Pi")).toHaveLength(2);
  expect(told).toContainEqual(expect.stringContaining("SKILL.md"));
  expect(told.filter((text) => text.includes("failed"))).toEqual([]);
  expect(asked).toEqual([]);
  writeFileSync(join(config, "AGENTS.md"), "Be quick");
  await ask(session, "Again", access);
  expect(toolsIn(requests[3])).toContain("ls"); // Also after Pi has read its configuration again.
});
