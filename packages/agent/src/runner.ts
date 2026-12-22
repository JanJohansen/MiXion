// Runs one conversation, for any harness.

import { fileURLToPath } from "node:url";
import { MixionError } from "@mixion/core";
import type { Asker, Caller, DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import { type Agents, isSame } from "./agents";
import type { DashboardAuthor } from "./dashboard-author";
import type { FlowAuthor } from "./flow-author";
import type { House } from "./house";
import { People } from "./people";
import { prepareModel, unlessStopped } from "./model";
import { Pictures } from "./pictures";
import type { Conversation, Definition, HarnessProgram, Message, PersonRequest, Question, ToolUse } from "./program";

/** It has examples, for agents that make flows. */
const FLOW_SKILL = { name: "make-a-flow", folder: fileURLToPath(new URL("../skills/make-a-flow", import.meta.url)) };
const MOST_MESSAGES = 200;
/** In characters. The hub refuses values above 1 MB. */
const MOST_TEXT = 400_000;
const LONGEST_TITLE = 60;
/** What people see of what a tool was given and what it returned. The harness has all of it. */
const LONGEST_DETAIL = 1000;
/** When the hub has had time to remove an object. */
const REMOVED_MS = 2000;

/** A question that waits, with the names of its pictures. */
interface Queued {
  text: string;
  names: string[];
  /** Whose permissions the agent has while it answers. Nobody's, if this program has been restarted since. */
  asker?: Asker | undefined;
}

export class SessionRunner {
  #conversation: Conversation | null = null;
  #abort: AbortController | null = null;
  #isWorking = false;
  #isClosed = false;
  /** Those of the questions that wait, in the same order. */
  #askers: (Asker | undefined)[] = [];
  readonly #people: People;
  readonly #flows: FlowAuthor | undefined;
  readonly #dashboards: DashboardAuthor | undefined;
  readonly #pictures: Pictures;
  #stopWatching = (): void => {};

  constructor(
    readonly hub: Hub,
    readonly node: OwnedObject<DefinitionOf<"Session@1">>,
    readonly agents: Agents,
    readonly house: House | null,
    readonly program: HarnessProgram,
    readonly saveMs: number,
    /** Empty if pictures cannot be sent. */
    pictureFolder = "",
  ) {
    this.#pictures = new Pictures(pictureFolder, this.#key);
    this.#flows = house?.flowAuthor();
    this.#dashboards = house?.dashboardAuthor();
    const { requests, state } = node.outs;
    this.#people = new People({
      patch: (change) => requests.patch(change),
      now: () => hub.now(),
      always: "Always in this conversation",
      onChange: (waiting) => {
        if (waiting > 0) state.set("waiting");
        else if (state.value === "waiting") state.set("working");
      },
    });
  }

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

    calls.send.handle(async ({ text, pictures = [] }, caller) => {
      if (!text.trim() && pictures.length === 0) throw new MixionError("invalid_value", "The question is empty");
      await this.#requireRight(caller);
      const names = this.#pictures.save(pictures);
      this.#setQueued([...this.#queued, { text, names, asker: this.#keep(caller) }]);
      outs.lastUsed.set(this.hub.now());
      void this.#work();
    });
    calls.stop.handle(() => {
      for (const asker of this.#askers) asker?.end();
      this.#setQueued([]);
      this.#forgetPictures();
      this.#abort?.abort();
    });
    calls.picture.handle(({ name }) => {
      const picture = this.#pictures.read(name);
      if (!picture) throw new MixionError("not_found", "This picture is not there any more");
      return picture;
    });
    calls.reply.handle((given, caller) => this.#people.reply(given, caller));
    calls.retry.handle(async (_, caller) => {
      await this.#requireRight(caller);
      this.#requireIdle();
      const ids = Object.keys(outs.messages.value ?? {});
      const last = ids.findLastIndex((id) => outs.messages.value![id]!.role === "user");
      if (last < 0) throw new MixionError("invalid_value", "Nothing has been asked yet");
      outs.messages.set(this.#without(ids.slice(last + 1)));
      void this.#work({ asker: this.#keep(caller) });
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
    this.#people.close();
    this.#abort?.abort();
    this.#stopWatching();
    this.#conversation?.close?.();
    for (const asker of this.#askers) asker?.end();
  }

  /** The agent acts for them until the question has been answered. Without tools, it needs nobody. */
  #keep({ asker }: Caller): Asker | undefined {
    return this.house ? asker?.keep() : undefined;
  }

  /** Removes what the harness has saved, if the conversation is really gone, and not only out of reach. */
  async forget(): Promise<void> {
    const { program, hub } = this;
    await new Promise((resolve) => setTimeout(resolve, REMOVED_MS));
    try {
      const { values } = await hub.request({ op: "stored", key: this.#key });
      if (values && Object.keys(values).length > 0) return;
      this.#pictures.keepOnly([]);
      await program.forget?.(this.#key);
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
    for (const name of ["problem", "answer", "messages", "queuedPictures", "queued", "uses", "definition", "lastUsed", "usage", "speed"] as const) {
      outs[name].set(outs[name].value as never);
    }
    const isInterrupted = !["idle", "failed"].includes(outs.state.value ?? "idle");
    if (isInterrupted) outs.problem.set("MiXion was restarted before the answer was complete");
    this.#endUses();
    this.#forgetPictures();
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
  async #work(retry?: { asker: Asker | undefined }): Promise<void> {
    if (this.#isWorking) return;
    this.#isWorking = true;
    const { outs } = this.node;
    try {
      let isGood = !retry || (await this.#answer(true, retry.asker));
      while (isGood && !this.#isClosed && outs.queued.value?.length) {
        const [{ text, names, asker }, ...others] = this.#queued as [Queued, ...Queued[]];
        this.#add({ role: "user", text, time: this.hub.now(), ...(names.length > 0 && { pictures: names }) });
        this.#setQueued(others);
        isGood = await this.#answer(false, asker);
      }
    } catch (error) {
      if (!this.#isClosed) this.hub.onWarning(`${this.node.id} failed: ${(error as Error).stack}`);
    } finally {
      this.#isWorking = false;
    }
  }

  /** Answers the last message. Returns whether the next question can be asked. */
  async #answer(isRetry: boolean, person: Asker | undefined): Promise<boolean> {
    const { outs, events } = this.node;
    const abort = new AbortController();
    this.#abort = abort;
    const { signal } = abort;
    const messages = Object.values(outs.messages.value ?? {}) as Message[];
    const begin = () => ({ role: "assistant" as const, text: "", thinking: "", time: this.hub.now(), isStopped: false });
    let reply = begin();
    let id = "";
    /** Whether what is sent as a stream has begun, and is not complete. */
    let isStreaming = false;
    const endStream = () => {
      if (isStreaming) outs.writing.write("", { end: true });
      isStreaming = false;
    };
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
      if (part === "thinking") return;
      outs.writing.write(text, { start: !isStreaming });
      isStreaming = true;
    };
    const timer = setInterval(save, this.saveMs);

    outs.problem.set("");
    outs.state.set("loading");
    try {
      const definition = await this.#currentDefinition();
      const model = await prepareModel(this.hub, definition.model, signal);
      const asked = messages.at(-1)!;
      if (asked.pictures?.length && !model.images) {
        throw new Error(`${model.name} cannot see pictures. Choose another model for the agent, or ask without them`);
      }
      const agent = this.node.ins.agent.value;
      // An administrator can have given the agent permissions of its own, which the hub then uses.
      const asker = person?.through(agent ?? "");
      const { rules, flows, missing, ...access } = await this.agents.readAccess(agent);
      // An agent that lacks its tools may pretend that it used them.
      const uses = Object.keys(rules).length > 0 || flows !== "off" ? "objects in MiXion" : access.skills.length > 0 ? "skills" : "";
      if (!this.house && uses) {
        throw new Error(`${definition.name} may use ${uses}, but what runs this conversation cannot. Start a new conversation`);
      }
      if (this.house && uses === "objects in MiXion" && !asker) {
        throw new Error("MiXion was restarted before this was answered, and the agent only acts for somebody who asks. Ask again");
      }
      const mode = asker && this.#flows ? await this.#flows.modeFor(flows, asker) : flows;
      const tools = [
        ...(this.house?.tools(rules, asker) ?? []),
        ...((asker && (await this.#dashboards?.tools({ rules, asker }))) ?? []),
        ...(this.#flows?.tools(rules, mode, asker) ?? []),
      ];
      const skills = mode === "draft" ? [...access.skills, FLOW_SKILL] : access.skills;
      this.#conversation ??= await this.program.open({ key: this.#key, agent: agent ?? "", definition });
      signal.throwIfAborted();
      for (const { id, problem } of missing) this.#use(`Read the skill ${id}`, {}).failed(problem);
      outs.state.set("working");
      const request = async (about: PersonRequest) => {
        const given = await this.#people.ask(about, signal);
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
          endStream();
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
      const pictureOf = (name: string) => this.#pictures.read(name);
      // Another model may not have the level that was chosen.
      const level = this.node.ins.thinking.value || definition.thinking || "";
      const question: Question = {
        text: asked.text ?? "",
        pictures: (asked.pictures ?? []).flatMap((name) => pictureOf(name) ?? []),
        pictureOf,
        thinking: model.thinking.includes(level) ? level : "",
        messages,
        model,
        isRetry,
        access: { ...access, tools, skills },
        answer,
        allow: this.#people.allowWith(request),
        request,
        signal,
      };
      await unlessStopped(this.#conversation.ask(question), signal);
      if (!reply.text.trim() && !hasDone) throw new Error("The model gave no answer");
      save();
      endStream();
      latest = reply.text || latest;
      outs.answer.set(latest);
      outs.state.set("idle");
      events.answered.emit({ text: latest });
      return true;
    } catch (error) {
      if (this.#isClosed) return false;
      endStream();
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
      person?.end();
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

  // --- Messages ---

  get #queued(): Queued[] {
    const { queued, queuedPictures } = this.node.outs;
    return (queued.value ?? []).map((text, index) => ({ text, names: [...(queuedPictures.value?.[index] ?? [])], asker: this.#askers[index] }));
  }

  #setQueued(all: Queued[]): void {
    const { queued, queuedPictures } = this.node.outs;
    this.#askers = all.map(({ asker }) => asker);
    queuedPictures.set(all.map(({ names }) => names));
    queued.set(all.map(({ text }) => text));
  }

  /** Those that no message has any more. */
  #forgetPictures(): void {
    const messages = Object.values(this.node.outs.messages.value ?? {});
    this.#pictures.keepOnly([...messages.flatMap(({ pictures = [] }) => pictures), ...this.#queued.flatMap(({ names }) => names)]);
  }

  /** Adds a message, and forgets the oldest ones if there are too many. Returns its name. */
  #add(message: Message): string {
    const { outs } = this.node;
    const before = outs.messages.value ?? {};
    const ids = Object.keys(before);
    // With zeros, since a name that is a number would not keep its place.
    const id = `m${String(Number(ids.at(-1)?.slice(1) ?? 0) + 1).padStart(6, "0")}`;
    if (ids.length === 0) this.#giveTitle(message.text || "A picture");
    let size = 0;
    const tooOld = ids.filter((_, index) => {
      const at = ids.length - 1 - index;
      const { text = "", thinking = "" } = before[ids[at]!]!;
      size += text.length + thinking.length;
      return index >= MOST_MESSAGES - 1 || size > MOST_TEXT;
    }).length;
    outs.messages.set({ ...this.#without(ids.slice(0, tooOld)), [id]: message });
    if (ids.slice(0, tooOld).some((id) => before[id]!.pictures?.length)) this.#forgetPictures();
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

export const shorten = (text: string) => (text.length > LONGEST_DETAIL ? `${text.slice(0, LONGEST_DETAIL)}…` : text);
