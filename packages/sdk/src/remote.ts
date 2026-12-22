// Handles for objects that somebody else may own.

import {
  applyPatch,
  type Descriptor,
  type Entry,
  type Gap,
  type HistoryPage,
  type HistoryQuery,
  type HubMessage,
  type Json,
  MixionError,
  type OpenOptions,
  type ResolvedType,
} from "@mixion/core";
import type { Behalf } from "./asker";
import type { Client } from "./client";
import { listen, read } from "./streams";
import type { FollowOptions, StreamListener, StreamOptions, SubscribeOptions, ValueInfo } from "./typed";

/** What a subscription to one port reports. */
interface PortListener {
  /** The owner has started to send. This happens again if it has been away. */
  onStart?(run: string, seq: number): void;
  onValue?(value: Json, info: ValueInfo): void;
  onEvent?(data: Json, info: ValueInfo): void;
  onStale?(value: Json, info: ValueInfo): void;
}

/** One subscription at the hub, shared by all listeners to the same handle. */
class PortSubscription {
  readonly #listeners = new Set<PortListener>();
  #info: ValueInfo = { stale: false, run: "", seq: 0, time: 0 };
  #value: Json = null;
  #hasValue = false;
  #stop: (() => void) | null = null;

  constructor(
    readonly client: Client,
    readonly object: string,
    readonly port: string,
    readonly maxHz?: number,
  ) {}

  add(listener: PortListener): () => void {
    this.#listeners.add(listener);
    if (this.#stop) {
      if (this.#info.run) listener.onStart?.(this.#info.run, this.#info.seq);
      if (this.#hasValue) listener.onValue?.(this.#value, this.#info);
      else if (this.#info.stale) listener.onStale?.(null, this.#info);
    } else {
      this.#start();
    }
    return () => {
      if (!this.#listeners.delete(listener) || this.#listeners.size > 0) return;
      this.#stop?.();
      this.#stop = null;
      this.#hasValue = false;
      this.#info = { stale: false, run: "", seq: 0, time: 0 };
    };
  }

  #start(): void {
    const { client, object, port, maxHz } = this;
    const { result, stop } = client.declare({
      build: () => ({ op: "subscribe", object, ports: [port], ...(maxHz && { maxHz }) }),
      onMessage: (message) => this.#receive(message),
      onOffline: () => this.#setStale(true),
    });
    this.#stop = stop;
    result.catch((error) => client.onWarning(`${object}#${port}: ${error.message}`));
  }

  #receive(message: HubMessage): void {
    switch (message.op) {
      case "subscribed":
        this.#info = { ...this.#info, run: message.run, seq: message.seq };
        this.#tell((listener) => listener.onStart?.(message.run, message.seq));
        break;
      case "value":
      case "patch": {
        const { seq, time, stale = false } = message;
        this.#info = { run: this.#info.run, seq, time, stale };
        this.#value = message.op === "value" ? message.value : applyPatch(this.#value, message.patch);
        this.#hasValue = true;
        this.#tell((listener) => listener.onValue?.(this.#value, this.#info));
        break;
      }
      case "event": {
        this.#info = { run: this.#info.run, seq: message.seq, time: message.time, stale: false };
        this.#tell((listener) => listener.onEvent?.(message.data, this.#info));
        break;
      }
      case "stale":
        this.#setStale(message.stale);
    }
  }

  #setStale(stale: boolean): void {
    if (this.#info.stale === stale) return;
    this.#info = { ...this.#info, stale };
    this.#tell((listener) => listener.onStale?.(this.#value, this.#info));
  }

  #tell(call: (listener: PortListener) => void): void {
    for (const listener of [...this.#listeners]) {
      if (!this.#listeners.has(listener)) continue;
      try {
        call(listener);
      } catch (error) {
        this.client.onWarning(`A listener to ${this.object}#${this.port} failed: ${(error as Error).stack}`);
      }
    }
  }
}

export class RemotePort {
  readonly #subscription: PortSubscription;

  constructor(
    readonly client: Client,
    readonly object: string,
    readonly port: string,
    readonly behalf?: Behalf,
  ) {
    this.#subscription = new PortSubscription(client, object, port);
  }

  get ref(): string {
    return `${this.object}#${this.port}`;
  }

  subscribe(
    listener: (value: any, info: ValueInfo) => void,
    { maxHz, onStart }: SubscribeOptions = {},
  ): () => void {
    const subscription = maxHz
      ? new PortSubscription(this.client, this.object, this.port, maxHz)
      : this.#subscription;
    // An event has no value that could be stale.
    const isEvent = this.port.startsWith("events.");
    return subscription.add({
      ...(isEvent ? { onEvent: listener } : { onValue: listener, onStale: listener }),
      ...(onStart && { onStart }),
    });
  }

  get(): Promise<any> {
    return new Promise((resolve) => {
      let stop = (): void => {};
      let isDone = false;
      const finish = (value: Json) => {
        isDone = true;
        resolve(value);
        stop();
      };
      stop = this.#subscription.add({ onValue: finish, onStale: finish });
      if (isDone) stop();
    });
  }

  // For streams, which have no value.

  listen(listener: StreamListener<any>, options?: StreamOptions): () => void {
    return listen(this.client, this.object, this.port, listener, options);
  }

  open(options: OpenOptions = {}): AsyncGenerator<any, void> {
    return read(this.client, this.object, this.port, options);
  }

  async set(value: Json): Promise<void> {
    const { object, port } = this;
    await this.client.request({ op: "set", object, port, value, ...this.behalf?.behalf });
  }

  async patch(patch: Json): Promise<void> {
    const { object, port } = this;
    await this.client.request({ op: "set", object, port, patch, ...this.behalf?.behalf });
  }

  async history(query: HistoryQuery = {}): Promise<HistoryPage> {
    const { object, port } = this;
    const { entries, next } = await this.client.request({ op: "history", object, port, ...query });
    return { entries, next } as HistoryPage;
  }

  /**
   * Joins history and live entries (DESIGN 6.4): it holds back what arrives while it reads the
   * history, and uses `run` and `seq` to leave out what it has already delivered. It does the
   * same each time the owner or the connection has been away.
   */
  follow({ last = 0 }: FollowOptions = {}): AsyncGenerator<any, void> {
    const waiting = { wake: () => {}, isStopped: false };
    const generator = this.#follow(last, waiting);
    const finish = generator.return.bind(generator);
    // Without this, stopping would have to wait for the next entry.
    generator.return = (value) => {
      waiting.isStopped = true;
      waiting.wake();
      return finish(value);
    };
    return generator;
  }

  async *#follow(
    last: number,
    waiting: { wake: () => void; isStopped: boolean },
  ): AsyncGenerator<any, void> {
    const isEvent = this.port.startsWith("events.");
    const queue: (Entry | Gap)[] = [];
    /** The last entry that was delivered, or where we came in. */
    let position: Omit<Entry, "value"> | null = null;
    let held: Entry[] | null = null;
    let round = 0;
    /** The end of the last gap. Whoever has the history may tell about the same one again. */
    let gapEnd = 0;

    const skip = (gap: Gap) => {
      if (gap.to <= Math.max(gapEnd, position?.time ?? 0)) return;
      gapEnd = gap.to;
      queue.push(gap);
    };

    const deliver = (entry: Entry) => {
      const isSameRun = entry.run === position?.run;
      const expected = isSameRun ? position!.seq + 1 : 1;
      if (isSameRun && entry.seq < expected) return;
      // Values can be combined, but the numbers of events have no holes unless some are lost.
      if (isEvent && position && entry.seq > expected && gapEnd <= position.time) {
        skip({ gap: true, from: position.time, to: entry.time });
      }
      queue.push(entry);
      position = entry;
      waiting.wake();
    };

    const catchUp = async (run: string, seq: number) => {
      const current = ++round;
      const isFirst = position === null;
      held = [];
      const query: HistoryQuery = isFirst ? { last } : { from: position!.time - 1000 };
      try {
        for (let cursor = ""; !isFirst || last > 0; ) {
          const page = await this.history(cursor ? { ...query, cursor } : query);
          if (current !== round) return;
          for (const entry of page.entries) {
            if ("gap" in entry) skip(entry);
            else deliver(entry);
          }
          cursor = page.next;
          // The rest has arrived, or will arrive, through the subscription.
          if (!cursor || (position?.run === run && position.seq >= seq)) break;
        }
      } catch (error) {
        if (current !== round) return;
        const code = error instanceof MixionError ? error.code : "failed";
        if (code === "offline") return; // Starts again when the owner is back.
        if (code !== "no_history") this.client.onWarning(`${this.ref}: ${(error as Error).message}`);
      }
      const arrived = held ?? [];
      held = null;
      position ??= { run, seq: isEvent ? seq : 0, time: this.client.now() };
      for (const entry of arrived) deliver(entry);
    };

    const onEntry = (value: Json, { run, seq, time }: ValueInfo) => {
      const entry = { run, seq, time, value };
      if (held) held.push(entry);
      else deliver(entry);
    };
    const stop = this.#subscription.add({
      onStart: (run, seq) => void catchUp(run, seq),
      onValue: (value, info) => {
        if (info.seq > 0) onEntry(value, info); // 0 means that nothing has been set yet.
      },
      onEvent: onEntry,
    });

    try {
      while (!waiting.isStopped) {
        while (queue.length > 0) yield queue.shift()!;
        await new Promise<void>((resolve) => (waiting.wake = resolve));
      }
    } finally {
      round++;
      stop();
    }
  }
}

/** The handle for a call is a function: `await lamp.calls.identify()`. */
export function callHandle(client: Client, object: string, port: string, behalf?: Behalf) {
  const call = port.slice("calls.".length);
  const invoke = async (args: Json = {}) =>
    (await client.request({ op: "call", object, call, args, ...behalf?.behalf })).value;
  return Object.assign(invoke, { ref: `${object}#${port}` });
}

export class RemoteObjectHandle {
  readonly ins = named((name) => this.port(`ins.${name}`));
  readonly outs = named((name) => this.port(`outs.${name}`));
  readonly events = named((name) => this.port(`events.${name}`));
  readonly calls = named((name) => this.port(`calls.${name}`));
  readonly callers = named((name) => this.port(`callers.${name}`));
  readonly #ports = new Map<string, unknown>();

  constructor(
    readonly client: Client,
    public descriptor: Descriptor,
    readonly behalf?: Behalf,
  ) {}

  /** The same object, where everything is done for somebody else. */
  as(behalf: Behalf): RemoteObjectHandle {
    return new RemoteObjectHandle(this.client, this.descriptor, behalf);
  }

  get id(): string {
    return this.descriptor.id;
  }
  get type(): string {
    return this.descriptor.type;
  }
  get name(): string {
    return this.descriptor.name;
  }
  get labels(): Record<string, string> {
    return this.descriptor.labels;
  }
  get online(): boolean {
    return this.descriptor.online;
  }

  has(port: string): boolean {
    return !this.descriptor.missing.includes(port);
  }

  port(name: string): any {
    let port = this.#ports.get(name);
    if (!port) this.#ports.set(name, (port = this.createPort(name)));
    return port;
  }

  /** The port is not there any more. */
  protected forget(name: string): void {
    this.#ports.delete(name);
  }

  protected createPort(name: string): unknown {
    if (name.startsWith("callers.")) return { ref: `${this.id}#${name}` }; // Only its owner can use it.
    return name.startsWith("calls.")
      ? callHandle(this.client, this.id, name, this.behalf)
      : new RemotePort(this.client, this.id, name, this.behalf);
  }

  async describe(): Promise<ResolvedType> {
    const { type } = await this.client.request({ op: "describe", object: this.id });
    return type as ResolvedType;
  }

  async remove(): Promise<void> {
    if (this.behalf) await this.client.request({ op: "remove", object: this.id, ...this.behalf.behalf });
    else await this.client.removeObject(this.id);
  }
}

/** Makes `object.ins.on` work for any name, since the type may not be known. */
function named(get: (name: string) => unknown): any {
  return new Proxy(
    {},
    // Symbols are asked for by tools that print objects, and `then` by `await`.
    { get: (_, name) => (typeof name === "symbol" || name === "then" ? undefined : get(name)) },
  );
}
