// Runs one conversation, for any harness.

import { MixionError } from "@mixion/core";
import type { DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import { type Agents, isSame } from "./agents";
import { prepareModel, unlessStopped } from "./model";
import type { Conversation, Definition, HarnessProgram, Message } from "./program";

const MOST_MESSAGES = 200;
/** In characters. The hub refuses values above 1 MB. */
const MOST_TEXT = 400_000;
const LONGEST_TITLE = 60;

export class SessionRunner {
  #conversation: Conversation | null = null;
  #abort: AbortController | null = null;
  #isWorking = false;
  #isClosed = false;
  #stopWatching = (): void => {};

  constructor(
    readonly hub: Hub,
    readonly node: OwnedObject<DefinitionOf<"Session@1">>,
    readonly agents: Agents,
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

    calls.send.handle(({ text }) => {
      if (!text.trim()) throw new MixionError("invalid_value", "The question is empty");
      outs.queued.set([...(outs.queued.value ?? []), text]);
      outs.lastUsed.set(this.hub.now());
      void this.#work();
    });
    calls.stop.handle(() => {
      outs.queued.set([]);
      this.#abort?.abort();
    });
    calls.retry.handle(() => {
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

  /** The hub has saved everything, and nothing has changed while this program was away. */
  #restore(): void {
    const { outs } = this.node;
    for (const name of ["problem", "answer", "messages", "queued", "definition", "lastUsed", "usage", "speed"] as const) {
      outs[name].set(outs[name].value as never);
    }
    const isInterrupted = !["idle", "failed"].includes(outs.state.value ?? "idle");
    if (isInterrupted) outs.problem.set("MiXion was restarted before the answer was complete");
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

  /** Answers one question at a time, until there are no more or something goes wrong. */
  async #work(isRetry = false): Promise<void> {
    if (this.#isWorking) return;
    this.#isWorking = true;
    const { outs } = this.node;
    try {
      let isGood = !isRetry || (await this.#answer());
      while (isGood && !this.#isClosed && outs.queued.value?.length) {
        const [text, ...others] = outs.queued.value;
        this.#add({ role: "user", text: text!, time: this.hub.now() });
        outs.queued.set(others);
        isGood = await this.#answer();
      }
    } catch (error) {
      if (!this.#isClosed) this.hub.onWarning(`${this.node.id} failed: ${(error as Error).stack}`);
    } finally {
      this.#isWorking = false;
    }
  }

  /** Answers the last message. Returns whether the next question can be asked. */
  async #answer(): Promise<boolean> {
    const { outs, events } = this.node;
    const abort = new AbortController();
    this.#abort = abort;
    const { signal } = abort;
    const messages = Object.values(outs.messages.value ?? {}) as Message[];
    const reply = { role: "assistant" as const, text: "", thinking: "", time: this.hub.now(), isStopped: false };
    let id = "";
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
      const key = this.node.id.slice(this.node.id.indexOf("/") + 1);
      this.#conversation ??= await this.program.open({ key, definition });
      signal.throwIfAborted();
      outs.state.set("working");
      const answer = {
        text: (piece: string) => write("text", piece),
        thinking: (piece: string) => write("thinking", piece),
        usage: ({ input, output, seconds = 0 }: { input: number; output: number; seconds?: number }) => {
          const before = outs.usage.value ?? { input: 0, output: 0 };
          outs.usage.set({ input: before.input + input, output: before.output + output });
          outs.speed.set(seconds > 0 ? Math.round((output / seconds) * 10) / 10 : 0);
        },
      };
      const text = messages.at(-1)!.text ?? "";
      await unlessStopped(this.#conversation.ask({ text, messages, model, answer, signal }), signal);
      if (!reply.text.trim()) throw new Error("The model gave no answer");
      save();
      outs.answer.set(reply.text);
      outs.state.set("idle");
      events.answered.emit({ text: reply.text });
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
      if (!this.#isClosed) outs.lastUsed.set(this.hub.now());
    }
  }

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

  #without(ids: string[]): Record<string, Message> {
    const messages = Object.entries(this.node.outs.messages.value ?? {});
    return Object.fromEntries(messages.filter(([id]) => !ids.includes(id))) as Record<string, Message>;
  }

  #giveTitle(question: string): void {
    const line = question.trim().split("\n")[0]!.trim();
    const name = line.length > LONGEST_TITLE ? `${line.slice(0, LONGEST_TITLE).replace(/\s+\S*$/, "")}…` : line;
    this.node.rename({ name }).catch((error: Error) => this.hub.onWarning(error.message));
  }
}
