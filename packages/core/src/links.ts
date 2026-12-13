// A link carries values from an out to an in, or turns an event into a call (DESIGN 9).

import { type ErrorCode, MixionError } from "./errors";
import type { Feed, Receiver } from "./feeds";
import { type HubMessage, type LinkInfo, splitPortRef } from "./protocol";
import type { Field, Json, PortType } from "./types";
import { isPlainObject, own } from "./util";
import { checkValue } from "./values";

/** The parts of a link that are stored. */
export type StoredLink = Pick<LinkInfo, "id" | "from" | "to" | "exclusive" | "createdBy">;

/** A request without its id, which is added when it is sent. */
export type Unnumbered<T> = T extends { id: number } ? Omit<T, "id"> : never;

/** The client that owns the target of a link. */
export interface Target {
  send(message: HubMessage): void;
  request(message: Unnumbered<HubMessage>): Promise<unknown>;
}

export interface LinkContext {
  /** Null while the target is offline. */
  target(object: string): Target | null;
  /** The type of an in, with type variables replaced. */
  typeOf(ref: string): PortType | undefined;
  argsOf(ref: string): Record<string, Field> | undefined;
  onChange(link: Link): void;
}

export class Link implements Receiver {
  /** The feed of the source, or null if the link does not fit and is therefore not in use. */
  feed: Feed | null = null;
  readonly from: string;
  readonly to: string;
  readonly target: { object: string; port: string };
  #isOverridden = false;
  #problem: LinkInfo["problem"] = null;
  /** The value that the target has from this link, if nobody has changed it since. */
  #delivered: Json | undefined;

  constructor(
    readonly stored: StoredLink,
    readonly isMulti: boolean,
    readonly context: LinkContext,
  ) {
    this.from = stored.from;
    this.to = stored.to;
    this.target = splitPortRef(stored.to);
  }

  get info(): LinkInfo {
    return { ...this.stored, overridden: this.#isOverridden, problem: this.#problem };
  }

  onStart(): void {}

  onValue(feed: Feed, before?: Json, patch?: Json): void {
    const target = this.context.target(this.target.object);
    const type = this.context.typeOf(this.to);
    if (!target || !type) return;
    // An out that has never been set has nothing to say. Otherwise, a lamp would lose its value
    // each time a flow starts. An in with several links must know about all of them.
    if (feed.value === null && feed.seq === 0 && !this.isMulti) return;

    const problem = checkValue(type, feed.value);
    if (problem) {
      const at = problem.path ? `${problem.path} ` : "";
      this.setProblem("invalid_value", `The value ${at}${problem.message}`);
      return;
    }
    const canPatch = patch !== undefined && before === this.#delivered && !this.isMulti;
    this.#delivered = feed.value;
    this.setOverridden(false);
    this.#request(target, {
      op: "set",
      ...this.target,
      ...(canPatch ? { patch } : { value: feed.value }),
      by: this.stored.createdBy,
      source: this.from,
      ...(feed.isStale && { stale: true }),
    });
  }

  onStale(feed: Feed): void {
    this.context.target(this.target.object)?.send({
      op: "in.stale",
      ...this.target,
      source: this.from,
      stale: feed.isStale,
    });
  }

  onEvent(_feed: Feed, data: Json): void {
    const { object, port } = this.target;
    const target = this.context.target(object);
    if (!target) return this.setProblem("offline", "The event was lost, since the target is offline");

    // Pass on what fits. Matching has ensured that this covers all required arguments.
    const args: Record<string, Json> = {};
    for (const [name, field] of Object.entries(this.context.argsOf(this.to) ?? {})) {
      const value = isPlainObject(data) ? (own(data, name) as Json | undefined) : undefined;
      if (value !== undefined && !checkValue(field, value)) args[name] = value;
      else if (field.default !== undefined) args[name] = field.default;
    }
    const call = port.slice("calls.".length);
    const { createdBy: by } = this.stored;
    this.#request(target, { op: "call", object, call, args, by, source: this.from });
  }

  /** The target is back, and needs to know what the source has. */
  refresh(): void {
    this.#delivered = undefined;
    if (!this.feed) return;
    if (this.feed.hasValue) this.onValue(this.feed);
    else if (this.feed.isStale) this.onStale(this.feed);
  }

  setOverridden(isOverridden: boolean): void {
    if (isOverridden) this.#delivered = undefined;
    if (isOverridden === this.#isOverridden) return;
    this.#isOverridden = isOverridden;
    this.context.onChange(this);
  }

  setProblem(code: ErrorCode | null, message = ""): void {
    const problem = code && { code, message };
    if (problem?.code === this.#problem?.code && problem?.message === this.#problem?.message) return;
    this.#problem = problem;
    this.context.onChange(this);
  }

  #request(target: Target, message: Unnumbered<HubMessage>): void {
    target.request(message).then(
      () => this.feed && this.setProblem(null),
      (error) => {
        // The target gets the value again when it comes back.
        if (error instanceof MixionError && error.code === "offline" && message.op === "set") return;
        this.#delivered = undefined;
        this.setProblem(error instanceof MixionError ? error.code : "invalid_value", error.message);
      },
    );
  }
}
