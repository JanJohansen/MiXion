// A link carries values from an output to an input, lets an event set an input or make a call, or tells which
// call a call output makes (DESIGN 9).

import { type ErrorCode, MixionError, type Problem } from "./errors";
import type { Feed, Receiver } from "./feeds";
import { type HubMessage, type Identity, type LinkInfo, splitPortRef } from "./protocol";
import type { Field, Json, PortType } from "./types";
import { isPlainObject, own } from "./util";
import { checkValue } from "./values";

/** The parts of a link that are stored. */
export type StoredLink = Pick<LinkInfo, "id" | "from" | "to" | "exclusive" | "createdBy" | "through" | "mandate">;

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
  /** The type of an input, with type variables replaced. */
  typeOf(ref: string): PortType | undefined;
  /** The arguments of a call, or the data of an event. */
  fieldsOf(ref: string): Record<string, Field> | undefined;
  /** Sets an input once, as if somebody had done it by hand. */
  setOnce(link: Link, target: Target, value: Json): Promise<unknown>;
  /** Makes a call on an object of this owner. */
  call(target: Target, message: Linked): Promise<unknown>;
  onChange(link: Link): void;
}

/** A call that a link makes. */
export interface Linked {
  object: string;
  call: string;
  args: Json;
  by: Identity;
  through?: Identity;
  source: string;
}

export class Link implements Receiver {
  /** The feed of the source, or null if the link does not fit and is therefore not in use. */
  feed: Feed | null = null;
  readonly from: string;
  readonly to: string;
  readonly target: { object: string; port: string };
  /** It sets the target now and then, instead of following a value. */
  readonly isEvent: boolean;
  /** It begins at a call output, whose owner makes the call. It has no feed. */
  readonly isCaller: boolean;
  /** It fits, and whoever made it may still do this. */
  isActive = false;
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
    const { port } = splitPortRef(stored.from);
    this.isEvent = port.startsWith("events.");
    this.isCaller = port.startsWith("callers.");
  }

  /** Who is behind what it does. */
  get behind(): { by: Identity; through?: Identity } {
    const { createdBy: by, through } = this.stored;
    return { by, ...(through && { through }) };
  }

  get info(): LinkInfo {
    return { ...this.stored, overridden: this.#isOverridden, problem: this.#problem };
  }

  onStart(): void {}

  onValue(feed: Feed, before?: Json, patch?: Json): void {
    const target = this.context.target(this.target.object);
    const type = this.context.typeOf(this.to);
    if (!target || !type) return;
    // An output that has never been set has nothing to say. Otherwise, a lamp would lose its value
    // each time a flow starts. An input with several links must know about all of them.
    if (feed.value === null && feed.seq === 0 && !this.isMulti) return;

    const problem = checkValue(type, feed.value);
    if (problem) return this.#refuse(problem);
    const canPatch = patch !== undefined && before === this.#delivered && !this.isMulti;
    this.#delivered = feed.value;
    this.setOverridden(false);
    const sent = target.request({
      op: "set",
      ...this.target,
      ...(canPatch ? { patch } : { value: feed.value }),
      ...this.behind,
      source: this.from,
      ...(feed.isStale && { stale: true }),
    });
    this.#watch(sent, true);
  }

  onStale(feed: Feed): void {
    if (this.isEvent) return;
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

    if (port.startsWith("ins.")) {
      const [[name, field] = []] = Object.entries(this.context.fieldsOf(this.from) ?? {});
      const type = this.context.typeOf(this.to);
      if (!name || !field || !type) return;
      const given = isPlainObject(data) ? (own(data, name) as Json | undefined) : undefined;
      const value = given ?? field.default ?? null;
      const problem = checkValue(type, value);
      if (problem) return this.#refuse(problem);
      return this.#watch(this.context.setOnce(this, target, value));
    }

    this.#watch(this.context.call(target, this.callWith(data)));
  }

  /** The call that this link makes with the data of an event, or the arguments of a call output. */
  callWith(data: Json): Linked {
    const { object, port } = this.target;
    // Pass on what fits. Matching has ensured that this covers all required arguments.
    const args: Record<string, Json> = {};
    for (const [name, field] of Object.entries(this.context.fieldsOf(this.to) ?? {})) {
      const value = isPlainObject(data) ? (own(data, name) as Json | undefined) : undefined;
      if (value !== undefined && !checkValue(field, value)) args[name] = value;
      else if (field.default !== undefined) args[name] = field.default;
    }
    return { object, call: port.slice("calls.".length), args, ...this.behind, source: this.from };
  }

  /** Waits for a call that a call output has made, and shows a problem with it. */
  async watchCall<T>(call: Promise<T>): Promise<T> {
    this.#watch(call);
    return call;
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

  #refuse({ path, message }: Problem): void {
    this.setProblem("invalid_value", `The value ${path ? `${path} ` : ""}${message}`);
  }

  /** `isRepeated` tells that the target gets the value again when it comes back. */
  #watch(sent: Promise<unknown>, isRepeated = false): void {
    sent.then(
      () => this.isActive && this.setProblem(null),
      (error) => {
        if (error instanceof MixionError && error.code === "offline" && isRepeated) return;
        this.#delivered = undefined;
        this.setProblem(error instanceof MixionError ? error.code : "invalid_value", error.message);
      },
    );
  }
}
