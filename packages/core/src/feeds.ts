// How values and events travel from one owner to many receivers (DESIGN 6).
//
// A feed exists for each port that somebody receives from. The hub subscribes at the owner
// once, when the first receiver comes, and stops when the last one leaves.

import { applyPatch, updateFor } from "./patch";
import type { HubMessage } from "./protocol";
import type { Json } from "./types";

declare function setTimeout(run: () => void, ms: number): unknown;
declare function clearTimeout(timer: unknown): void;

export interface Receiver {
  /** The owner has started to send. This happens again when the owner has been away. */
  onStart(feed: Feed): void;
  /** `before` and `patch` are given if only a part of the value has changed. */
  onValue(feed: Feed, before?: Json, patch?: Json): void;
  onStale(feed: Feed): void;
  onEvent(feed: Feed, data: Json): void;
}

export class Feed {
  readonly receivers = new Set<Receiver>();
  /** Identifies the hub's own subscription at the owner, while there is one. */
  upstream: number | null = null;
  run = "";
  seq = 0;
  time = 0;
  value: Json = null;
  hasValue = false;
  #isLive = false;
  #isSourceStale = false;

  constructor(
    readonly object: string,
    readonly port: string,
  ) {}

  get isStale(): boolean {
    return !this.#isLive || this.#isSourceStale;
  }

  add(receiver: Receiver): void {
    this.receivers.add(receiver);
    if (this.#isLive) receiver.onStart(this);
    if (this.hasValue) receiver.onValue(this);
    else if (this.upstream === null) receiver.onStale(this);
  }

  start(run: string, seq: number): void {
    this.run = run;
    this.seq = seq;
    // Events have no first value to wait for.
    if (this.port.startsWith("events.")) this.#isLive = true;
    for (const receiver of this.receivers) receiver.onStart(this);
  }

  setValue(value: Json, seq: number, time: number, isStale: boolean): void {
    this.hasValue = true;
    this.#update(value, seq, time, isStale);
    for (const receiver of this.receivers) receiver.onValue(this);
  }

  patchValue(patch: Json, seq: number, time: number, isStale: boolean): void {
    const before = this.value;
    this.#update(applyPatch(before, patch), seq, time, isStale);
    for (const receiver of this.receivers) receiver.onValue(this, before, patch);
  }

  setStale(isStale: boolean): void {
    this.#isSourceStale = isStale;
    for (const receiver of this.receivers) receiver.onStale(this);
  }

  emit(data: Json, seq: number, time: number): void {
    this.seq = seq;
    this.time = time;
    for (const receiver of this.receivers) receiver.onEvent(this, data);
  }

  /** The owner has gone. The last value is kept, and is now stale. */
  goOffline(): void {
    this.upstream = null;
    this.#isLive = false;
    for (const receiver of this.receivers) receiver.onStale(this);
  }

  #update(value: Json, seq: number, time: number, isStale: boolean): void {
    this.value = value;
    this.seq = seq;
    this.time = time;
    this.#isLive = true;
    this.#isSourceStale = isStale;
  }
}

/** Where a subscriber's messages go. */
export interface Outlet {
  send(message: HubMessage): void;
  /** True if the client is slow. `whenReady` then tells when it has caught up. */
  isCongested(): boolean;
  whenReady(subscriber: Subscriber): void;
}

/**
 * Sends a feed to one client. If the client is slow, or wants fewer updates, the changes in
 * between are combined: it remembers what it sent last, and sends the difference from that.
 */
export class Subscriber implements Receiver {
  #sent: Json = null;
  #sentRun: string | null = null;
  #sentStale = false;
  #sentAt = 0;
  #timer: unknown = null;
  #isStopped = false;
  #feed: Feed | null = null;

  constructor(
    readonly sub: number,
    readonly outlet: Outlet,
    readonly minInterval: number,
  ) {}

  onStart(feed: Feed): void {
    const { port, run, seq } = feed;
    this.outlet.send({ op: "subscribed", sub: this.sub, port, run, seq });
  }

  onValue(feed: Feed, before?: Json, patch?: Json): void {
    this.#feed = feed;
    if (this.#mustWait()) return;
    const isInStep =
      patch !== undefined &&
      before === this.#sent &&
      feed.run === this.#sentRun &&
      feed.isStale === this.#sentStale;
    this.#send(feed, isInStep ? { patch } : undefined);
  }

  onStale(feed: Feed): void {
    this.#feed = feed;
    if (!this.#mustWait()) this.#send(feed);
  }

  onEvent({ port, seq, time }: Feed, data: Json): void {
    // Events are never combined. The transport disconnects a client that falls too far behind.
    this.outlet.send({ op: "event", sub: this.sub, port, seq, time, data });
  }

  /** Sends what has changed while the client was busy. */
  flush(): void {
    if (this.#feed && !this.#isStopped && !this.#mustWait()) this.#send(this.#feed);
  }

  stop(): void {
    this.#isStopped = true;
    clearTimeout(this.#timer);
  }

  /** The client may no longer read this port. `feed.add` starts it again. */
  withdraw(port: string): void {
    this.#feed = null;
    if (!this.#sentStale) this.outlet.send({ op: "stale", sub: this.sub, port, stale: true });
    this.#sentStale = true;
  }

  #mustWait(): boolean {
    if (this.outlet.isCongested()) {
      this.outlet.whenReady(this);
      return true;
    }
    if (this.#timer !== null) return true;
    const remaining = this.#sentAt + this.minInterval - Date.now();
    if (remaining <= 0) return false;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.flush();
    }, remaining);
    return true;
  }

  #send(feed: Feed, update?: { patch: Json }): void {
    const { port, seq, time, isStale } = feed;
    const { sub } = this;
    if (!feed.hasValue) {
      if (this.#sentStale !== isStale) this.outlet.send({ op: "stale", sub, port, stale: isStale });
      this.#sentStale = isStale;
      return;
    }
    const change =
      update ??
      (feed.run === this.#sentRun ? updateFor(this.#sent, feed.value) : { value: feed.value });
    const stale = isStale ? { stale: true } : {};
    if (!change) {
      if (this.#sentStale !== isStale) this.outlet.send({ op: "stale", sub, port, stale: isStale });
    } else if ("patch" in change) {
      this.outlet.send({ op: "patch", sub, port, seq, time, patch: change.patch, ...stale });
    } else {
      this.outlet.send({ op: "value", sub, port, seq, time, value: change.value, ...stale });
    }
    this.#sent = feed.value;
    this.#sentRun = feed.run;
    this.#sentStale = isStale;
    // The first real value must not wait because the port had none until now.
    if (this.minInterval > 0 && seq > 0) this.#sentAt = Date.now();
  }
}
