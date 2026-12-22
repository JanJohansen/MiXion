// The node "AskAgent" in flows: each question has a session of its own, and they are
// answered one after another. The call `ask` returns when its question has been answered.

import { isMessage, latestAnswer } from "@mixion/agent";
import { MixionError } from "@mixion/core";
import type { Asker as Person, DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import type { Harness, Manager } from "./manager";

/** The hub refuses values above 1 MB. */
const MOST_QUEUED = 200;
const LONGEST_QUESTION = 4000;
/** In a flow, the link that gives the agent may come after the first question. */
const AGENT_MS = 5000;

/** Who asked a question, and waits for the answer. */
interface Waiting {
  person: Person | undefined;
  resolve(result: { text: string }): void;
  reject(error: Error): void;
}

type Node = OwnedObject<DefinitionOf<"AskAgent@1">>;

/** `retryMs` is how often it tries again when no harness is running. */
export async function offerAsk(hub: Hub, manager: Manager, { retryMs = 5000 } = {}): Promise<void> {
  await hub.offer("AskAgent@1", { label: "AskAgent", category: "AI", persist: true }, (node) => {
    const asker = new Asker(hub, node as Node, manager, retryMs);
    asker.begin();
    return () => asker.close();
  });
}

class Asker {
  #isWorking = false;
  /** For the questions in the queue, in the same order. Those from before this program was restarted have none. */
  #waiting: (Waiting | undefined)[] = [];
  readonly #closing = new AbortController();

  constructor(
    readonly hub: Hub,
    readonly node: Node,
    readonly manager: Manager,
    readonly retryMs: number,
  ) {}

  begin(): void {
    const { outs, calls } = this.node;
    // What the hub has saved is still true.
    outs.answer.set(outs.answer.value ?? "");
    outs.error.set(outs.error.value ?? "");
    outs.queued.set(outs.queued.value ?? []);
    calls.ask.handle(({ text }, { by, may, asker }) => {
      if (!text.trim()) throw new MixionError("invalid_value", "The question is empty");
      if (text.length > LONGEST_QUESTION) {
        throw new MixionError("value_too_large", `A question may have ${LONGEST_QUESTION} characters, and this has ${text.length}`);
      }
      const queued = outs.queued.value ?? [];
      if (queued.length >= MOST_QUEUED) throw new MixionError("denied", `${MOST_QUEUED} questions wait already`);
      const { promise, resolve, reject } = Promise.withResolvers<{ text: string }>();
      this.#waiting = [...queued.map((_, index) => this.#waiting[index]), { person: asker?.keep(), resolve, reject }];
      outs.queued.set([...queued, { text, session: "", client: by.client, maySystem: may.includes("system") }]);
      void this.#work();
      return promise;
    });
    void this.#work();
  }

  close(): void {
    this.#closing.abort();
    for (const waiting of this.#waiting) {
      waiting?.reject(new Error("It was stopped before the agent had answered"));
      waiting?.person?.end();
    }
  }

  async #work(): Promise<void> {
    if (this.#isWorking) return;
    this.#isWorking = true;
    const { outs, events } = this.node;
    const { signal } = this.#closing;
    while (!signal.aborted && outs.queued.value?.length) {
      const { text: question } = outs.queued.value[0]!;
      let problem = "";
      let answer = "";
      try {
        const { session, text } = await this.#answer();
        answer = text;
        if (signal.aborted) break;
        outs.answer.set(text);
        events.answered.emit({ question, text, session });
      } catch (error) {
        if (signal.aborted) break;
        problem = (error as Error).message;
        if (error instanceof MixionError && error.code === "offline") {
          // It keeps its place.
          outs.error.set(`${problem}. The question waits`);
          await pause(this.retryMs, signal);
          continue;
        }
      }
      outs.error.set(problem);
      const waiting = this.#waiting.shift();
      if (problem) waiting?.reject(new Error(problem));
      else waiting?.resolve({ text: answer });
      waiting?.person?.end();
      outs.queued.set((outs.queued.value ?? []).slice(1));
    }
    this.#isWorking = false;
  }

  /** Answers the first question. If it has a session already, this program was restarted meanwhile. */
  async #answer(): Promise<{ session: string; text: string }> {
    const { outs, id } = this.node;
    const { text, session: earlier = "", client = "", maySystem = false } = outs.queued.value![0]!;
    if (earlier) {
      const harness = await this.manager.open(earlier);
      const hasBegun = this.manager.entries(earlier).some(isMessage) || (await harness.outs.queued.get())?.length;
      return { session: earlier, text: await this.#follow(earlier, harness, hasBegun ? null : text) };
    }
    const agent = await this.#agent();
    if (!this.#waiting[0]?.person && (await this.#usesThings(agent))) {
      throw new MixionError("denied", "MiXion was restarted before this was answered, and the agent only acts for somebody who asks. Ask again");
    }
    const { session, harness } = await this.manager.create({ agent, startedBy: { client, node: id }, maySystem });
    const [first, ...others] = outs.queued.value!;
    outs.queued.set([{ ...first!, session }, ...others]);
    return { session, text: await this.#follow(session, harness, text) };
  }

  async #usesThings(id: string): Promise<boolean> {
    const { ins } = this.hub.object(id, "Agent@1");
    const [accessRules, flows] = await Promise.all([ins.accessRules.get(), ins.flows.get()]);
    return Object.keys(accessRules ?? {}).length > 0 || (flows ?? "off") !== "off";
  }

  async #agent(): Promise<string> {
    const { agent } = this.node.ins;
    for (const end = Date.now() + AGENT_MS; !agent.value && Date.now() < end; ) await pause(50, this.#closing.signal);
    if (!agent.value) throw new MixionError("invalid_value", "It has no agent");
    return agent.value;
  }

  /** Asks the question, if there is one, and waits for the answer for as long as it takes. */
  #follow(session: string, harness: Harness, question: string | null): Promise<string> {
    const { signal } = this.#closing;
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    const stops: (() => void)[] = [];
    const fail = (message: string) => reject(new Error(message));
    // Without a question, it may be over already.
    let hasWorked = question === null;
    const finish = () => {
      const text = latestAnswer(this.manager.entries(session));
      if (text) resolve(text);
      else fail("The answer was stopped");
    };
    const onAbort = () => fail("It was removed");
    signal.addEventListener("abort", onAbort);
    stops.push(
      () => signal.removeEventListener("abort", onAbort),
      harness.events.answered.subscribe(({ text }) => resolve(text)),
      harness.outs.status.subscribe((status, { stale }) => {
        if (stale || status === null) return;
        if (status === "error") harness.outs.error.get().then((error) => fail(error || "It failed"), reject);
        else if (status !== "idle") hasWorked = true;
        else if (hasWorked) finish();
      }),
    );
    const found = this.hub.discover("Session@1", { id: session });
    found.on("removed", () => fail("The session was removed"));
    stops.push(() => found.stop());
    const person = this.#waiting[0]?.person;
    if (question !== null) (person ? harness.as(person) : harness).calls.send({ text: question }).catch(reject);
    return promise.finally(() => stops.forEach((stop) => stop()));
  }
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const end = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", end);
      resolve();
    };
    const timer = setTimeout(end, ms);
    signal.addEventListener("abort", end);
  });
}
