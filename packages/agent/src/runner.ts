// Runs one conversation, for any harness.

import { MixionError } from "@mixion/core";
import type { Caller, DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import { type Agents, isSame } from "./agents";
import type { House } from "./house";
import { prepareModel, unlessStopped } from "./model";
import type { Allow, Conversation, Definition, HarnessProgram, Message, PersonRequest, Question, ToolUse } from "./program";

const MOST_MESSAGES = 200;
/** In characters. The hub refuses values above 1 MB. */
const MOST_TEXT = 400_000;
const LONGEST_TITLE = 60;
/** What people see of what a tool was given and what it returned. The harness has all of it. */
const LONGEST_DETAIL = 1000;
/** When the hub has had time to remove an object. */
const REMOVED_MS = 2000;

const YES = "Yes";
const ALWAYS = "Always in this conversation";
const NO = "No";

export class SessionRunner {
  #conversation: Conversation | null = null;
  #abort: AbortController | null = null;
  #isWorking = false;
  #isClosed = false;
  /** What somebody has said "always" to. */
  readonly #allowed = new Set<string>();
  readonly #requests = new Map<string, { needsSystem: boolean; options: string[]; answer(text: string): void }>();
  #requestCount = 0;
  #stopWatching = (): void => {};

  constructor(
    readonly hub: Hub,
    readonly node: OwnedObject<DefinitionOf<"Session@1">>,
    readonly agents: Agents,
    readonly house: House | null,
    readonly program: HarnessProgram,
    readonly saveMs: number,
  ) {}

  async begin(): Promise<void> {
    const { ins, outs, calls } = this.node;
    if (outs.lastUsed.value) this.#restore();
    else {
      // In a flow, a link can give it an agent later.
      if (ins.agent.value) outs.definition.set(await this.agents.read(ins.agent.value));
      outs.lastUsed.set(this.hub.now());
    }
    ins.agent.onChange(() => this.#watchAgent());
    this.#watchAgent();

    calls.send.handle(async ({ text }, caller) => {
      if (!text.trim()) throw new MixionError("invalid_value", "The question is empty");
      await this.#requireRight(caller);
      outs.queued.set([...(outs.queued.value ?? []), text]);
      outs.lastUsed.set(this.hub.now());
      void this.#work();
    });
    calls.stop.handle(() => {
      outs.queued.set([]);
      this.#abort?.abort();
    });
    calls.reply.handle(({ request: id, answer }, { may }) => {
      const request = this.#requests.get(id);
      if (!request) throw new MixionError("not_found", "It is not waiting for this any more");
      if (request.needsSystem && !may.includes("system")) {
        throw new MixionError("denied", "Only those with the permission `system` may answer this");
      }
      if (answer && request.options.length > 0 && !request.options.includes(answer)) {
        throw new MixionError("invalid_value", `The answer must be one of: ${request.options.join(", ")}`);
      }
      request.answer(answer);
    });
    calls.retry.handle(async (_, caller) => {
      await this.#requireRight(caller);
      this.#requireIdle();
      const ids = Object.keys(outs.messages.value ?? {});
      const last = ids.findLastIndex((id) => outs.messages.value![id]!.role === "user");
      if (last < 0) throw new MixionError("invalid_value", "Nothing has been asked yet");
      outs.messages.set(this.#without(ids.slice(last + 1)));
      void this.#work(true);
    });
    calls.rename.handle(({ name }) => this.node.rename({ name: name.trim() || "Conversation" }));
    calls.update.handle(async () => {
      this.#requireIdle();
      const definition = await this.agents.read(ins.agent.value);
      this.#requireIdle(); // Somebody can have asked something meanwhile.
      this.#define(definition);
    });
    if (outs.state.value === "idle" && outs.queued.value?.length) void this.#work();
  }

  close(): void {
    this.#isClosed = true;
    this.#abort?.abort();
    this.#stopWatching();
    this.#conversation?.close?.();
  }

  /** Removes what the harness has saved, if the conversation is really gone, and not only out of reach. */
  async forget(): Promise<void> {
    const { program, hub } = this;
    if (!program.forget) return;
    await new Promise((resolve) => setTimeout(resolve, REMOVED_MS));
    try {
      const { values } = await hub.request({ op: "stored", key: this.#key });
      if (!values || Object.keys(values).length === 0) await program.forget(this.#key);
    } catch (error) {
      hub.onWarning(`What was saved about ${this.node.id} is still there: ${(error as Error).message}`);
    }
  }

  get #key(): string {
    return this.node.id.slice(this.node.id.indexOf("/") + 1);
  }

  /** The hub has saved everything, and nothing has changed while this program was away. */
  #restore(): void {
    const { outs } = this.node;
    for (const name of ["problem", "answer", "messages", "queued", "uses", "definition", "lastUsed", "usage", "speed"] as const) {
      outs[name].set(outs[name].value as never);
    }
    const isInterrupted = !["idle", "failed"].includes(outs.state.value ?? "idle");
    if (isInterrupted) outs.problem.set("MiXion was restarted before the answer was complete");
    this.#endUses();
    outs.state.set(isInterrupted ? "failed" : outs.state.value);
  }

  /** Nobody is there to call `update`, so a node follows its agent. */
  get #isInFlow(): boolean {
    return this.node.descriptor.internal;
  }

  /** A question can come before the agent, or a change of it, has been heard of. */
  async #currentDefinition(): Promise<Definition> {
    const { ins, outs } = this.node;
    const before = outs.definition.value;
    if (before && !this.#isInFlow) return before;
    const now = await this.agents.read(ins.agent.value).catch((error) => {
      if (before) return before; // It can go on without its agent.
      throw error;
    });
    if (!before || !isSame(before, now)) this.#define(now);
    return now;
  }

  #define(definition: Definition): void {
    this.#conversation?.close?.();
    this.#conversation = null;
    this.node.outs.definition.set(definition);
    this.node.outs.outdated.set(false);
  }

  #watchAgent(): void {
    this.#stopWatching();
    this.#stopWatching = (): void => {};
    const { ins, outs } = this.node;
    const agent = ins.agent.value;
    if (!agent) return;
    this.#stopWatching = this.agents.watch(agent, (now) => {
      const before = outs.definition.value;
      const isDifferent = !before || !isSame(before, now);
      const canFollow = !before || (this.#isInFlow && !this.#isWorking);
      if (isDifferent && canFollow) this.#define(now);
      else outs.outdated.set(isDifferent);
    });
  }

  #requireIdle(): void {
    if (this.#isWorking) throw new MixionError("denied", "Wait until the answer is complete, or stop it");
  }

  /** An agent that does not ask can do everything on the machine, for whoever talks to it. */
  async #requireRight({ may }: Caller): Promise<void> {
    if (!this.house || may.includes("system")) return;
    const { ownTools } = await this.agents.readAccess(this.node.ins.agent.value);
    if (ownTools !== "on") return;
    const { name } = this.node.outs.definition.value ?? { name: "The agent" };
    throw new MixionError(
      "denied",
      `${name} may use files and commands without asking, so only those with the permission \`system\` may use it`,
    );
  }

  /** Answers one question at a time, until there are no more or something goes wrong. */
  async #work(isRetry = false): Promise<void> {
    if (this.#isWorking) return;
    this.#isWorking = true;
    const { outs } = this.node;
    try {
      let isGood = !isRetry || (await this.#answer(true));
      while (isGood && !this.#isClosed && outs.queued.value?.length) {
        const [text, ...others] = outs.queued.value;
        this.#add({ role: "user", text: text!, time: this.hub.now() });
        outs.queued.set(others);
        isGood = await this.#answer(false);
      }
    } catch (error) {
      if (!this.#isClosed) this.hub.onWarning(`${this.node.id} failed: ${(error as Error).stack}`);
    } finally {
      this.#isWorking = false;
    }
  }

  /** Answers the last message. Returns whether the next question can be asked. */
  async #answer(isRetry: boolean): Promise<boolean> {
    const { outs, events } = this.node;
    const abort = new AbortController();
    this.#abort = abort;
    const { signal } = abort;
    const messages = Object.values(outs.messages.value ?? {}) as Message[];
    const begin = () => ({ role: "assistant" as const, text: "", thinking: "", time: this.hub.now(), isStopped: false });
    let reply = begin();
    let id = "";
    /** The latest text, since nothing may come after a tool. */
    let latest = "";
    let hasDone = false;
    /** What is written is saved now and then, for those who come later and for the hub. */
    let isSaved = true;
    const save = () => {
      if (isSaved) return;
      isSaved = true;
      if (id) outs.messages.patch({ [id]: { ...reply } });
      else id = this.#add({ ...reply });
    };
    const write = (part: "text" | "thinking", text: string) => {
      if (signal.aborted || !text) return;
      const at = reply[part].length;
      reply[part] += text;
      isSaved = false;
      if (!id) save();
      events.piece.emit({ message: id, part, at, text });
    };
    const timer = setInterval(save, this.saveMs);

    outs.problem.set("");
    outs.state.set("loading");
    try {
      const definition = await this.#currentDefinition();
      const model = await prepareModel(this.hub, definition.model, signal);
      const agent = this.node.ins.agent.value;
      const { rules, missing, ...access } = await this.agents.readAccess(agent);
      // An agent that lacks its tools may pretend that it used them.
      const uses = Object.keys(rules).length > 0 ? "things in MiXion" : access.skills.length > 0 ? "skills" : "";
      if (!this.house && uses) {
        throw new Error(`${definition.name} may use ${uses}, but what runs this conversation cannot. Start a new conversation`);
      }
      const tools = this.house?.tools(rules) ?? [];
      this.#conversation ??= await this.program.open({ key: this.#key, agent: agent ?? "", definition });
      signal.throwIfAborted();
      for (const { id, problem } of missing) this.#use(`Read the skill ${id}`, {}).failed(problem);
      outs.state.set("working");
      const request = async (about: PersonRequest) => {
        const given = await this.#request(about, signal);
        // The model server may have stopped while nobody answered.
        await prepareModel(this.hub, definition.model, signal);
        return given;
      };
      const answer = {
        text: (piece: string) => write("text", piece),
        thinking: (piece: string) => write("thinking", piece),
        tool: (name: string, args: Record<string, unknown>): ToolUse => {
          if (signal.aborted) return { done: () => {}, failed: () => {} };
          save();
          latest = reply.text || latest;
          reply = begin();
          id = "";
          hasDone = true;
          const about = tools.find((tool) => tool.name === name)?.describe(args) ?? name;
          return this.#use(about, args);
        },
        usage: ({ input, output, seconds = 0 }: { input: number; output: number; seconds?: number }) => {
          const before = outs.usage.value ?? { input: 0, output: 0 };
          outs.usage.set({ input: before.input + input, output: before.output + output });
          outs.speed.set(seconds > 0 ? Math.round((output / seconds) * 10) / 10 : 0);
        },
      };
      const question: Question = {
        text: messages.at(-1)!.text ?? "",
        messages,
        model,
        isRetry,
        access: { ...access, tools },
        answer,
        allow: this.#allowWith(request),
        request,
        signal,
      };
      await unlessStopped(this.#conversation.ask(question), signal);
      if (!reply.text.trim() && !hasDone) throw new Error("The model gave no answer");
      save();
      latest = reply.text || latest;
      outs.answer.set(latest);
      outs.state.set("idle");
      events.answered.emit({ text: latest });
      return true;
    } catch (error) {
      if (this.#isClosed) return false;
      if (id) {
        Object.assign(reply, { isStopped: true });
        isSaved = false;
        save();
      }
      if (!signal.aborted) {
        outs.problem.set((error as Error).message);
        outs.state.set("failed");
        return false;
      }
      outs.state.set("idle");
      return true;
    } finally {
      clearInterval(timer);
      abort.abort(); // Nothing more can come from this answer.
      if (!this.#isClosed) this.#endUses();
      if (!this.#isClosed) outs.lastUsed.set(this.hub.now());
    }
  }

  // --- Tools, and what a person must answer ---

  #use(text: string, args: Record<string, unknown>): ToolUse {
    const { outs } = this.node;
    const id = this.#add({ role: "tool", text, time: this.hub.now() });
    const input = Object.keys(args).length > 0 ? shorten(JSON.stringify(args, null, 1)) : "";
    outs.uses.patch({ [id]: { input, output: "", state: "running" } });
    const end = (state: "done" | "failed", output: string) => {
      if (this.#isClosed || outs.uses.value?.[id]?.state !== "running") return;
      outs.uses.patch({ [id]: { output: shorten(output), state } });
    };
    return { done: (output) => end("done", output), failed: (message) => end("failed", message) };
  }

  /** Those that were being used when the answer ended. */
  #endUses(): void {
    const { uses } = this.node.outs;
    for (const [id, { state }] of Object.entries(uses.value ?? {})) {
      if (state === "running") uses.patch({ [id]: { output: "It was stopped", state: "failed" } });
    }
  }

  #request(
    { title, text = "", options = [], suggestion = "", needsSystem = false }: PersonRequest,
    signal: AbortSignal,
  ): Promise<string> {
    const { outs } = this.node;
    const id = `r${++this.#requestCount}`;
    const answered = new Promise<string>((answer) => this.#requests.set(id, { needsSystem, options, answer }));
    outs.requests.patch({ [id]: { title, text, options, suggestion, needsSystem, time: this.hub.now() } });
    outs.state.set("waiting");
    return unlessStopped(answered, signal).finally(() => {
      this.#requests.delete(id);
      if (this.#isClosed) return;
      outs.requests.patch({ [id]: null });
      if (outs.state.value === "waiting" && this.#requests.size === 0) outs.state.set("working");
    });
  }

  #allowWith(request: (about: PersonRequest) => Promise<string>): Allow {
    return async ({ title, text, kind, needsSystem }) => {
      if (this.#allowed.has(kind)) return;
      const answer = await request({ title, text, needsSystem, options: [YES, ALWAYS, NO] });
      if (answer === ALWAYS) this.#allowed.add(kind);
      if (answer !== YES && answer !== ALWAYS) {
        throw new Error("A person said no to this. Do not try it in another way; tell them what you wanted to do");
      }
    };
  }

  // --- Messages ---

  /** Adds a message, and forgets the oldest ones if there are too many. Returns its name. */
  #add(message: Message): string {
    const { outs } = this.node;
    const before = outs.messages.value ?? {};
    const ids = Object.keys(before);
    // With zeros, since a name that is a number would not keep its place.
    const id = `m${String(Number(ids.at(-1)?.slice(1) ?? 0) + 1).padStart(6, "0")}`;
    if (ids.length === 0) this.#giveTitle(message.text ?? "");
    let size = 0;
    const tooOld = ids.filter((_, index) => {
      const at = ids.length - 1 - index;
      const { text = "", thinking = "" } = before[ids[at]!]!;
      size += text.length + thinking.length;
      return index >= MOST_MESSAGES - 1 || size > MOST_TEXT;
    }).length;
    outs.messages.set({ ...this.#without(ids.slice(0, tooOld)), [id]: message });
    return id;
  }

  /** The other messages. What tools did in the ones that are left out is forgotten. */
  #without(ids: string[]): Record<string, Message> {
    const { messages, uses } = this.node.outs;
    const isKept = ([id]: [string, unknown]) => !ids.includes(id);
    if (ids.some((id) => uses.value?.[id])) uses.set(Object.fromEntries(Object.entries(uses.value ?? {}).filter(isKept)));
    return Object.fromEntries(Object.entries(messages.value ?? {}).filter(isKept)) as Record<string, Message>;
  }

  #giveTitle(question: string): void {
    const line = question.trim().split("\n")[0]!.trim();
    const name = line.length > LONGEST_TITLE ? `${line.slice(0, LONGEST_TITLE).replace(/\s+\S*$/, "")}…` : line;
    this.node.rename({ name }).catch((error: Error) => this.hub.onWarning(error.message));
  }
}

const shorten = (text: string) => (text.length > LONGEST_DETAIL ? `${text.slice(0, LONGEST_DETAIL)}…` : text);
