// Asks people, for a conversation or an outside agent, and waits for their answers.

import { MixionError } from "@mixion/core";
import type { Caller } from "@mixion/sdk";
import { unlessStopped } from "./model";
import type { Allow, PersonRequest } from "./program";

const YES = "Yes";
const NO = "No";

interface PeopleOptions {
  /** Changes the out `requests`. */
  patch(change: Record<string, object | null>): void;
  now(): number;
  /** The answer that is remembered, such as "Always in this conversation". */
  always: string;
  /** How many requests wait now. */
  onChange?(waiting: number): void;
}

export class People {
  readonly #waiting = new Map<string, { needsSystem: boolean; options: string[]; answer(text: string): void }>();
  /** What somebody has said "always" to. */
  readonly #allowed = new Set<string>();
  #count = 0;
  #isClosed = false;

  constructor(readonly options: PeopleOptions) {}

  /** Waits for as long as it takes. */
  ask({ title, text = "", options = [], suggestion = "", needsSystem = false }: PersonRequest, signal: AbortSignal): Promise<string> {
    const { patch, now, onChange } = this.options;
    const id = `r${++this.#count}`;
    const answered = new Promise<string>((answer) => this.#waiting.set(id, { needsSystem, options, answer }));
    patch({ [id]: { title, text, options, suggestion, needsSystem, time: now() } });
    onChange?.(this.#waiting.size);
    return unlessStopped(answered, signal).finally(() => {
      this.#waiting.delete(id);
      if (this.#isClosed) return;
      patch({ [id]: null });
      onChange?.(this.#waiting.size);
    });
  }

  /** The call `reply`. */
  reply({ request: id, answer = "" }: { request: string; answer?: string }, { may }: Pick<Caller, "may">): void {
    const request = this.#waiting.get(id);
    if (!request) throw new MixionError("not_found", "It is not waiting for this any more");
    if (request.needsSystem && !may.includes("system")) {
      throw new MixionError("denied", "Only those with the permission `system` may answer this");
    }
    if (answer && request.options.length > 0 && !request.options.includes(answer)) {
      throw new MixionError("invalid_value", `The answer must be one of: ${request.options.join(", ")}`);
    }
    request.answer(answer);
  }

  /** Asks whether something may be done, unless somebody has said always. */
  allowWith(ask: (about: PersonRequest) => Promise<string>): Allow {
    const { always } = this.options;
    return async ({ title, text, kind, needsSystem }) => {
      if (this.#allowed.has(kind)) return;
      const answer = await ask({ title, text, needsSystem, options: [YES, always, NO] });
      if (answer === always) this.#allowed.add(kind);
      if (answer !== YES && answer !== always) {
        throw new Error("A person said no to this. Do not try it in another way; tell them what you wanted to do");
      }
    };
  }

  /** Nothing is told any more. */
  close(): void {
    this.#isClosed = true;
  }
}
