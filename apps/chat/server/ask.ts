// The node "Ask an agent" in flows: each question has a conversation of its own, and they are
// answered one after another.

import { MixionError } from "@mixion/core";
import type { Asker as Person, DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import type { Manager, Session } from "./manager";

/** The hub refuses values above 1 MB. */
const MOST_QUEUED = 200;
const LONGEST_QUESTION = 4000;
/** In a flow, the link that gives the agent may come after the first question. */
const AGENT_MS = 5000;

type Node = OwnedObject<DefinitionOf<"AskAgent@1">>;

/** `retryMs` is how often it tries again when no harness is running. */
export async function offerAsk(hub: Hub, manager: Manager, { retryMs = 5000 } = {}): Promise<void> {
  await hub.offer("AskAgent@1", { label: "Ask an agent", category: "AI", persist: true }, (node) => {
    const asker = new Asker(hub, node as Node, manager, retryMs);
    asker.begin();
    return () => asker.close();
  });
}

class Asker {
  #isWorking = false;
  /** Who asked the questions that wait, in the same order, as far as this program has not been restarted since. */
  #people: (Person | undefined)[] = [];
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
    outs.problem.set(outs.problem.value ?? "");
    outs.queued.set(outs.queued.value ?? []);
    calls.ask.handle(({ text }, { by, may, asker }) => {
      if (!text.trim()) throw new MixionError("invalid_value", "The question is empty");
      if (text.length > LONGEST_QUESTION) {
        throw new MixionError("value_too_large", `A question may have ${LONGEST_QUESTION} characters, and this has ${text.length}`);
      }
      const queued = outs.queued.value ?? [];
      if (queued.length >= MOST_QUEUED) throw new MixionError("denied", `${MOST_QUEUED} questions wait already`);
      this.#people = [...queued.map((_, index) => this.#people[index]), asker?.keep()];
      outs.queued.set([...queued, { text, session: "", client: by.client, maySystem: may.includes("system") }]);
      void this.#work();
    });
    void this.#work();
  }

  close(): void {
    this.#closing.abort();
    for (const person of this.#people) person?.end();
  }

  async #work(): Promise<void> {
    if (this.#isWorking) return;
    this.#isWorking = true;
    const { outs, events } = this.node;
    const { signal } = this.#closing;
    while (!signal.aborted && outs.queued.value?.length) {
      const { text: question } = outs.queued.value[0]!;
      let problem = "";
      try {
        const { session, text } = await this.#answer();
        if (signal.aborted) break;
        outs.answer.set(text);
        events.answered.emit({ question, text, session });
      } catch (error) {
        if (signal.aborted) break;
        problem = (error as Error).message;
        if (error instanceof MixionError && error.code === "offline") {
          // It keeps its place.
          outs.problem.set(`${problem}. The question waits`);
          await pause(this.retryMs, signal);
          continue;
        }
      }
      outs.problem.set(problem);
      this.#people.shift()?.end();
      outs.queued.set((outs.queued.value ?? []).slice(1));
    }
    this.#isWorking = false;
  }

  /** Answers the first question. If it has a conversation already, this program was restarted meanwhile. */
  async #answer(): Promise<{ session: string; text: string }> {
    const { outs, id } = this.node;
    const { text, session: earlier = "", client = "", maySystem = false } = outs.queued.value![0]!;
    if (earlier) {
      const session = this.hub.object(earlier, "Session@1") as unknown as Session;
      const hasBegun = Object.keys((await session.outs.messages.get()) ?? {}).length > 0 || (await session.outs.queued.get())?.length;
      return { session: earlier, text: await this.#follow(session, hasBegun ? null : text) };
    }
    const agent = await this.#agent();
    if (!this.#people[0] && (await this.#usesThings(agent))) {
      throw new MixionError("denied", "MiXion was restarted before this was answered, and the agent only acts for somebody who asks. Ask again");
    }
    const session = await this.manager.open(agent, { startedBy: { client, node: id }, maySystem });
    const [first, ...others] = outs.queued.value!;
    outs.queued.set([{ ...first!, session: session.id }, ...others]);
    return { session: session.id, text: await this.#follow(session, text) };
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
  #follow(session: Session, question: string | null): Promise<string> {
    const { signal } = this.#closing;
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    const stops: (() => void)[] = [];
    const fail = (message: string) => reject(new Error(message));
    // Without a question, it may be over already.
    let hasWorked = question === null;
    const finish = async () => {
      const text = await session.outs.answer.get();
      if (text) resolve(text);
      else fail("The answer was stopped");
    };
    const onAbort = () => fail("It was removed");
    signal.addEventListener("abort", onAbort);
    stops.push(
      () => signal.removeEventListener("abort", onAbort),
      session.events.answered.subscribe(({ text }) => resolve(text)),
      session.outs.state.subscribe((state, { stale }) => {
        if (stale || state === null) return;
        if (state === "failed") session.outs.problem.get().then((problem) => fail(problem || "It failed"), reject);
        else if (state !== "idle") hasWorked = true;
        else if (hasWorked) finish().catch(reject);
      }),
    );
    const found = this.hub.discover("Session@1", { id: session.id });
    found.on("removed", () => fail("The conversation was removed"));
    stops.push(() => found.stop());
    const [person] = this.#people;
    if (question !== null) (person ? session.as(person) : session).calls.send({ text: question }).catch(reject);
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
