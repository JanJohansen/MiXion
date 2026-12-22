// One harness: the work with one session, for any harness type (DESIGN 14.7).

import { fileURLToPath } from "node:url";
import { MixionError } from "@mixion/core";
import type { Asker, CallCause, DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import { type Agents, isSame } from "./agents";
import type { DashboardAuthor } from "./dashboard-author";
import { afterRetries, type By, contextOf, latestMessage } from "./entries";
import type { FlowAuthor } from "./flow-author";
import type { House } from "./house";
import { prepareModel, unlessStopped } from "./model";
import { People } from "./people";
import type { Answer, Definition, HarnessProgram, PersonRequest, ToolUse, Turn, Work } from "./program";
import { newId, type SessionLog, type Sessions } from "./session-log";

/** It has examples, for agents that make flows. */
const FLOW_SKILL = { name: "make-a-flow", folder: fileURLToPath(new URL("../skills/make-a-flow", import.meta.url)) };

/** A message that waits, with the names of its pictures. */
interface Queued {
  text: string;
  pictures: string[];
  by: By;
  /** Whose permissions the agent has during the turn. Nobody's, if this program has been restarted since. */
  asker?: Asker | undefined;
}

export class HarnessRunner {
  #work: { work: Work; definition: Definition; session: string } | null = null;
  #log: SessionLog | null = null;
  #claiming: Promise<SessionLog> | null = null;
  #abort: AbortController | null = null;
  #isWorking = false;
  readonly #closing = new AbortController();
  /** Those of the messages that wait, in the same order. */
  #askers: (Asker | undefined)[] = [];
  /** The turn that is being done. */
  #turn = "";
  readonly #people: People;
  readonly #flows: FlowAuthor | undefined;
  readonly #dashboards: DashboardAuthor | undefined;

  constructor(
    readonly hub: Hub,
    readonly node: OwnedObject<DefinitionOf<"Harness@1">>,
    readonly agents: Agents,
    readonly sessions: Sessions,
    readonly house: House | null,
    readonly program: HarnessProgram,
    readonly saveMs: number,
  ) {
    this.#flows = house?.flowAuthor();
    this.#dashboards = house?.dashboardAuthor();
    const { requests, status } = node.outs;
    this.#people = new People({
      patch: (change) => requests.patch(change),
      now: () => hub.now(),
      always: "Always in this session",
      onAsk: ({ title, text = "", options = [] }, isApproval) =>
        this.#log!.add(this.#turn, isApproval ? { approvalRequest: { title, text, options } } : { question: { title, text, options } }),
      onReply: (request, answer, by) => void this.#log?.add(this.#turn, { reply: { request, answer, by } }),
      onChange: (waiting) => {
        if (waiting > 0) status.set("waiting");
        else if (status.value === "waiting") status.set("working");
      },
    });
  }

  begin(): void {
    const { ins, outs, calls } = this.node;
    calls.send.handle(async ({ text, pictures = [] }, caller) => {
      if (!text.trim() && pictures.length === 0) throw new MixionError("invalid_value", "The message is empty");
      await this.#requireRight(caller);
      const names = pictures.length > 0 ? await (await this.#claim()).savePictures(pictures) : [];
      this.#setQueued([...this.#queued, { text, pictures: names, by: byOf(caller), asker: this.#keep(caller) }]);
      void this.#run();
    });
    calls.stop.handle(() => {
      for (const asker of this.#askers) asker?.end();
      this.#setQueued([]);
      this.#abort?.abort();
    });
    calls.reply.handle((given, caller) => this.#people.reply(given, caller, byOf(caller)));
    calls.retry.handle(async (_, caller) => {
      await this.#requireRight(caller);
      const log = await this.#claim();
      if (this.#isWorking) throw new MixionError("denied", "Wait until the answer is complete, or stop it");
      const message = latestMessage(afterRetries(log.entries));
      if (!message) throw new MixionError("invalid_value", "Nothing has been sent yet");
      void this.#run({ message: message.id, asker: this.#keep(caller) });
    });

    if (outs.currentSession.value !== null) this.#restore();
    ins.session.onChange((session) => {
      if (session && session !== this.#log?.id) void this.#change();
    });
    // Without a session, one begins with the first message.
    if (ins.session.value || outs.currentSession.value) void this.#begin();
    else if (outs.queued.value?.length) void this.#run();
  }

  close(): void {
    this.#closing.abort();
    this.#people.close();
    this.#abort?.abort();
    this.#work?.work.close?.();
    this.#log?.close();
    for (const asker of this.#askers) asker?.end();
  }

  get #isClosed(): boolean {
    return this.#closing.signal.aborted;
  }

  /** The agent acts for them until the turn is complete. Without tools, it needs nobody. */
  #keep({ asker }: CallCause): Asker | undefined {
    return this.house ? asker?.keep() : undefined;
  }

  // --- The session ---

  /** The session of this harness, which begins with the first use of it. */
  #claim(): Promise<SessionLog> {
    if (this.#log) return Promise.resolve(this.#log);
    this.#claiming ??= this.#claimNow().finally(() => (this.#claiming = null));
    return this.#claiming;
  }

  async #claimNow(): Promise<SessionLog> {
    const { ins, outs, id } = this.node;
    const { signal } = this.#closing;
    let isTold = false;
    const onWait = ({ message }: Error) => {
      if (!isTold) this.hub.onWarning(`${id} waits: ${message}`);
      isTold = true;
      outs.status.set("loading");
    };
    const chosen = ins.session.value ?? "";
    const claim = (session: string) => this.sessions.claim(id, session, ins.agent.value ?? "", signal, onWait);
    const log = await claim(chosen || (outs.currentSession.value ?? "")).catch((error) => {
      // Its own session has been removed, so it begins another one.
      if (!chosen && error instanceof MixionError && error.code === "not_found") return claim("");
      throw error;
    });
    this.#endInterrupted(log);
    this.#log = log;
    outs.currentSession.set(log.id);
    return log;
  }

  /** After it has been made or restarted, or when it has got another session. */
  async #begin(): Promise<void> {
    const { outs } = this.node;
    try {
      const log = await this.#claim();
      if (this.#isWorking) return;
      const { error } = log.entries.findLast(({ data, usage }) => !data && !usage) ?? {};
      if (error !== undefined) return this.#fail(error); // It can be tried again.
      outs.error.set("");
      outs.status.set("idle");
      void this.#run();
    } catch (error) {
      this.#fail((error as Error).message);
    }
  }

  async #change(): Promise<void> {
    if (this.#isWorking) return; // It changes when the turn is complete.
    this.#leave();
    await this.#begin();
  }

  #leave(): void {
    this.#log?.close();
    this.#log = null;
    this.#work?.work.close?.();
    this.#work = null;
    this.node.outs.answer.set("");
  }

  #fail(message: string): void {
    if (this.#isClosed) return;
    const { outs } = this.node;
    outs.error.set(message || "It failed");
    outs.status.set("error");
  }

  /** The hub has saved everything, and nothing has changed while this program was away. */
  #restore(): void {
    const { outs } = this.node;
    for (const name of ["currentSession", "error", "answer", "partial", "queued", "speed", "status"] as const) {
      outs[name].set(outs[name].value as never);
    }
  }

  /** Completes what was left in the middle when this program stopped. */
  #endInterrupted(log: SessionLog): void {
    const { outs } = this.node;
    const { partial } = outs;
    const last = log.entries.findLast(({ data, usage }) => !data && !usage);
    const wasWorking = ["loading", "working", "waiting"].includes(outs.status.value ?? "");
    if (partial.value) {
      const { id, turn = "", text = "", thinking = "" } = partial.value;
      if (!log.entries.some((entry) => entry.id === id)) log.add(turn, { answer: { text, ...(thinking && { thinking }), isStopped: true } }, id);
      partial.set(null);
    }
    if (!last || !wasWorking || last.error !== undefined || (last.answer && !last.answer.isStopped)) return;
    this.#endCalls(log, last.turn);
    log.add(last.turn, { error: "MiXion was restarted before the answer was complete" });
  }

  /** Tool calls without a result, such as when somebody has stopped the turn. */
  #endCalls(log: SessionLog, turn: string): void {
    const all = log.entries.filter((entry) => entry.turn === turn);
    const ended = new Set(all.flatMap(({ toolResult }) => toolResult?.toolCall ?? []));
    for (const { id, toolCall } of all) {
      if (toolCall && !ended.has(id)) log.add(turn, { toolResult: { toolCall: id, text: "It was stopped", isError: true } });
    }
  }

  // --- The turns ---

  /** That of a session is used if this harness has none of its own. */
  async #agent(): Promise<string> {
    const own = this.node.ins.agent.value;
    if (own) return own;
    const session = this.#log?.id ?? this.node.ins.session.value;
    return (session && (await this.hub.object(session, "Session@1").ins.agent.get())) || "";
  }

  /** An agent that does not ask can do everything on the machine, for whoever talks to it. */
  async #requireRight({ may }: CallCause): Promise<void> {
    if (!this.house || may.includes("system")) return;
    const agent = await this.#agent();
    const { ownTools } = await this.agents.readAccess(agent);
    if (ownTools !== "on") return;
    throw new MixionError(
      "denied",
      `${this.agents.nameOf(agent)} may use files and commands without asking, so only those with the permission \`system\` may use it`,
    );
  }

  /** Does one turn at a time, until no message waits or something goes wrong. */
  async #run(retry?: { message: string; asker: Asker | undefined }): Promise<void> {
    if (this.#isWorking) return;
    this.#isWorking = true;
    const { outs, ins } = this.node;
    try {
      const log = await this.#claim();
      let isGood = true;
      if (retry) isGood = await this.#do(log, log.add("", { retry: { message: retry.message } }), true, retry.asker);
      while (isGood && !this.#isClosed && outs.queued.value?.length) {
        const [{ text, pictures, by, asker }, ...others] = this.#queued as [Queued, ...Queued[]];
        const turn = log.add("", { message: { text, ...(pictures.length > 0 && { pictures }), by } });
        this.#setQueued(others);
        isGood = await this.#do(log, turn, false, asker);
      }
    } catch (error) {
      this.#fail((error as Error).message);
    } finally {
      this.#isWorking = false;
    }
    if (!this.#isClosed && ins.session.value && ins.session.value !== this.#log?.id) await this.#change();
  }

  /** Answers the latest message. Returns whether the next one can have its turn. */
  async #do(log: SessionLog, turn: string, isRetry: boolean, person: Asker | undefined): Promise<boolean> {
    const { outs, events } = this.node;
    const abort = new AbortController();
    this.#abort = abort;
    this.#turn = turn;
    const { signal } = abort;
    const writer = new Writer(log, turn, this.node, this.saveMs);
    outs.error.set("");
    outs.status.set("loading");
    try {
      const agent = await this.#agent();
      const definition = await this.agents.read(agent);
      const model = await prepareModel(this.hub, definition.model, signal);
      writer.model = model.name;
      const entries = contextOf(log.entries);
      const { message } = latestMessage(entries)!;
      const pictures = message.pictures ?? [];
      if (pictures.length > 0 && !model.images) {
        throw new Error(`${model.name} cannot see pictures. Choose another model for the agent, or send the message without them`);
      }
      // An administrator can have given the agent permissions of its own, which the hub then uses.
      const asker = person?.through(agent);
      const { rules, flows, missing, ...access } = await this.agents.readAccess(agent);
      // An agent that lacks its tools may pretend that it used them.
      const uses = Object.keys(rules).length > 0 || flows !== "off" ? "objects in MiXion" : access.skills.length > 0 ? "skills" : "";
      if (!this.house && uses) {
        throw new Error(`${definition.name} may use ${uses}, but this harness type cannot. Choose one with tools, such as Pi`);
      }
      if (this.house && uses === "objects in MiXion" && !asker) {
        throw new Error("MiXion was restarted before this was answered, and the agent only acts for somebody who asks. Send the message again");
      }
      const mode = asker && this.#flows ? await this.#flows.modeFor(flows, asker) : flows;
      const tools = [
        ...(this.house?.tools(rules, asker) ?? []),
        ...((asker && (await this.#dashboards?.tools({ rules, asker }))) ?? []),
        ...(this.#flows?.tools(rules, mode, asker) ?? []),
      ];
      const skills = mode === "draft" ? [...access.skills, FLOW_SKILL] : access.skills;
      const work = await this.#open(log, agent, definition);
      signal.throwIfAborted();
      for (const { id, problem } of missing) writer.tool("skill", { skill: id }, `Read the skill ${id}`, false).failed(problem);
      const thinking = await this.hub.object(log.id, "Session@1").ins.thinking.get();
      const level = thinking || definition.thinking || ""; // Another model may not have the level that was chosen.
      const request = async (about: PersonRequest, isApproval = false) => {
        const given = await this.#people.ask(about, signal, isApproval);
        // The model provider may have stopped while nobody answered.
        await prepareModel(this.hub, definition.model, signal);
        return given;
      };
      const answer: Answer = {
        text: (part) => !signal.aborted && writer.write("text", part),
        thinking: (part) => !signal.aborted && writer.write("thinking", part),
        tool: (name, args) => {
          if (signal.aborted) return { done: () => {}, failed: () => {} };
          return writer.tool(name, args, tools.find((tool) => tool.name === name)?.describe(args) ?? name);
        },
        usage: ({ input, output, seconds = 0 }) => {
          log.add(turn, { usage: { input, output, ...(seconds > 0 && { seconds: Math.round(seconds * 1000) / 1000 }) } });
          outs.speed.set(seconds > 0 ? Math.round((output / seconds) * 10) / 10 : 0);
        },
        systemPrompt: (text) => {
          if (text && log.entries.findLast(({ systemPrompt }) => systemPrompt)?.systemPrompt !== text) log.add(turn, { systemPrompt: text });
        },
        summary: (text, firstKept) => void log.add(turn, { summary: { text, firstKept } }),
        data: (name, items) => void (items.length > 0 && log.add(turn, { data: { [name]: [...items] } })),
      };
      const about: Turn = {
        id: turn,
        text: message.text,
        pictures: pictures.flatMap((name) => log.picture(name) ?? []),
        pictureOf: log.picture,
        thinking: model.thinking.includes(level) ? level : "",
        entries,
        model,
        isRetry,
        access: { ...access, tools, skills },
        answer,
        allow: this.#people.allowWith((about) => request(about, true)),
        request,
        saved: () => log.saved(),
        signal,
      };
      await log.saved();
      signal.throwIfAborted();
      outs.status.set("working");
      await unlessStopped(work.run(about), signal);
      if (!writer.hasAnswer) throw new Error("The model gave no answer");
      const text = writer.end();
      await log.saved();
      outs.answer.set(text);
      outs.status.set("idle");
      events.answered.emit({ text });
      return true;
    } catch (error) {
      if (this.#isClosed) return false;
      const isStopped = signal.aborted;
      writer.end(true);
      this.#endCalls(log, turn);
      if (isStopped) {
        outs.status.set("idle");
        return true;
      }
      const { message } = error as Error;
      log.add(turn, { error: message });
      this.#fail(message);
      return false;
    } finally {
      writer.close();
      abort.abort(); // Nothing more can come from this turn.
      person?.end();
    }
  }

  /** What goes on from turn to turn. A change of the agent begins it again, from the entries. */
  async #open(log: SessionLog, agent: string, definition: Definition): Promise<Work> {
    const now = this.#work;
    if (now && now.session === log.id && isSame(now.definition, definition)) return now.work;
    now?.work.close?.();
    this.#work = null;
    const work = await this.program.open({ agent, definition, entries: () => log.entries, pictureOf: log.picture });
    this.#work = { work, definition, session: log.id };
    return work;
  }

  // --- The queue ---

  get #queued(): Queued[] {
    return (this.node.outs.queued.value ?? []).map(({ text, pictures = [], by = {} }, index) => ({
      text,
      pictures: [...pictures],
      by,
      asker: this.#askers[index],
    }));
  }

  #setQueued(all: Queued[]): void {
    this.#askers = all.map(({ asker }) => asker);
    this.node.outs.queued.set(all.map(({ text, pictures, by }) => ({ text, pictures, by: { ...by } })));
  }
}

/** Collects an answer while it is being written, and adds it to the session when it is complete. */
class Writer {
  model = "";
  /** The id that the entry will get. Empty if nothing has been written since the latest one. */
  #id = "";
  #text = "";
  #thinking = "";
  /** The latest text, since nothing may come after a tool. */
  #latest = "";
  #hasTool = false;
  #isSaved = true;
  /** Whether what is sent as a stream has begun, and is not complete. */
  #isStreaming = false;
  readonly #timer: ReturnType<typeof setInterval>;

  constructor(
    readonly log: SessionLog,
    readonly turn: string,
    readonly node: OwnedObject<DefinitionOf<"Harness@1">>,
    saveMs: number,
  ) {
    this.#timer = setInterval(() => this.#save(), saveMs);
  }

  get hasAnswer(): boolean {
    return this.#hasTool || this.#text.trim() !== "";
  }

  write(part: "text" | "thinking", text: string): void {
    if (!text) return;
    const { outs, events } = this.node;
    const at = (part === "text" ? this.#text : this.#thinking).length;
    if (part === "text") this.#text += text;
    else this.#thinking += text;
    this.#isSaved = false;
    if (!this.#id) {
      this.#id = newId();
      this.#save();
    }
    events.part.emit({ id: this.#id, turn: this.turn, part, at, text });
    if (part === "thinking") return;
    outs.writing.write(text, { start: !this.#isStreaming });
    this.#isStreaming = true;
  }

  /** `isAnswer` is false for what the model did not ask for. */
  tool(tool: string, args: Record<string, unknown>, title: string, isAnswer = true): ToolUse {
    this.end();
    this.#hasTool ||= isAnswer;
    const { log, turn } = this;
    const id = log.add(turn, { toolCall: { tool, title, arguments: args as Record<string, never> } });
    let isOver = false;
    const end = (text: string, isError: boolean) => {
      // The turn can have ended first, and has then given it a result.
      if (isOver || log.entries.some(({ toolResult }) => toolResult?.toolCall === id)) return;
      isOver = true;
      log.add(turn, { toolResult: { toolCall: id, text, ...(isError && { isError }) } });
    };
    return { done: (text) => end(text, false), failed: (text) => end(text, true) };
  }

  /** Adds what has been written. Returns the latest text. */
  end(isStopped = false): string {
    const { outs } = this.node;
    if (this.#isStreaming) outs.writing.write("", { end: true });
    this.#isStreaming = false;
    if (this.#id) {
      const [text, thinking] = [this.#text, this.#thinking];
      this.log.add(this.turn, { answer: { text, ...(thinking && { thinking }), model: this.model, ...(isStopped && { isStopped }) } }, this.#id);
      this.#latest = text || this.#latest;
    }
    this.#id = this.#text = this.#thinking = "";
    this.#isSaved = true;
    if (outs.partial.value) outs.partial.set(null);
    return this.#latest;
  }

  close(): void {
    clearInterval(this.#timer);
  }

  /** For those who come later, and for the hub. */
  #save(): void {
    if (this.#isSaved) return;
    this.#isSaved = true;
    this.node.outs.partial.set({ id: this.#id, turn: this.turn, text: this.#text, thinking: this.#thinking });
  }
}

const byOf = ({ by, source }: CallCause): By => ({ ...by, ...(source && { node: source.split("#")[0]! }) });
