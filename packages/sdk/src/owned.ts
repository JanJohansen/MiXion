// Objects that this program shares, and the values it keeps for them.

import {
  applyPatch,
  checkPatched,
  checkValue,
  copyJson,
  type Entry,
  type HistoryPage,
  type HistoryQuery,
  type HubMessage,
  isPlainObject,
  isStream,
  type Json,
  MixionError,
  own,
  type Port,
  type PortType,
  type Problem,
  type ResolvedType,
  type ShareOptions as ShareMessage,
  type StoredValues,
  updateFor,
} from "@mixion/core";
import { Asker } from "./asker";
import type { Client } from "./client";
import { type Moment, type PastReader, readEntries, readMoments } from "./history";
import { callHandle, RemoteObjectHandle, RemotePort } from "./remote";
import { StreamSource } from "./streams";
import type { CallCause, Cause } from "./typed";

export interface ShareOptions extends Partial<Omit<ShareMessage, "created">> {
  /** Starting values for inputs. */
  ins?: Record<string, unknown>;
  /** What is known about outputs already, so that nobody sees the object without its values. */
  outs?: Record<string, unknown>;
  /** How many entries of history to keep in memory, by port: { "events.line": 1000 }. */
  keep?: Record<string, number>;
  /** Tells what a value was earlier, for a program that can find that output, such as from a server. */
  history?: PastReader;
  /** It was made from an offer before this program restarted, so others may remove it. */
  created?: boolean;
  /** Called when it has been removed, but not when the connection is lost. */
  onRemove?: () => void;
}

type SetMessage = Extract<HubMessage, { op: "set" }>;
type CallMessage = Extract<HubMessage, { op: "call" }>;
type HistoryMessage = Extract<HubMessage, { op: "history" }>;

/** A port with numbered values or events that others can subscribe to. */
abstract class SourcePort extends RemotePort {
  protected seq = 0;
  protected time = 0;
  /** The hub's subscription, while somebody receives from this port. */
  #upstream: number | null = null;
  readonly #entries: Entry[] = [];
  readonly #demandListeners = new Set<(demand: { active: boolean }) => void>();

  constructor(
    client: Client,
    object: string,
    port: string,
    readonly valueType: PortType,
    readonly keep: number,
  ) {
    super(client, object, port);
  }

  onDemand(listener: (demand: { active: boolean }) => void): () => void {
    this.#demandListeners.add(listener);
    if (this.#upstream !== null) listener({ active: true });
    return () => this.#demandListeners.delete(listener);
  }

  start(sub: number): void {
    this.#upstream = sub;
    const { run } = this.client;
    this.client.send({ op: "subscribed", sub, port: this.port, run, seq: this.seq });
    this.sendCurrent(sub);
    for (const listener of this.#demandListeners) listener({ active: true });
  }

  stop(): void {
    if (this.#upstream === null) return;
    this.#upstream = null;
    for (const listener of this.#demandListeners) listener({ active: false });
  }

  get sub(): number | null {
    return this.#upstream;
  }

  protected abstract sendCurrent(sub: number): void;

  protected record(value: Json): void {
    this.seq++;
    this.time = this.client.now();
    if (this.keep === 0) return;
    this.#entries.push({ run: this.client.run, seq: this.seq, time: this.time, value });
    if (this.#entries.length > this.keep) this.#entries.shift();
  }

  readHistory(query: HistoryQuery): HistoryPage {
    if (this.keep === 0) throw new MixionError("no_history", `${this.ref} has no history`);
    return readEntries(this.#entries, query);
  }
}

/** An input or an output. */
export class ValuePort extends SourcePort {
  #value: Json;
  #isStale = false;
  readonly #listeners = new Set<(value: any, cause: Cause) => void>();
  readonly #updateListeners = new Set<() => void>();
  /** A change that arrived before anybody listened. */
  #unheard: Cause | null = null;
  readonly sources = new Map<string, { value: Json; stale: boolean; isDefault?: boolean }>();

  constructor(
    client: Client,
    object: string,
    port: string,
    readonly type: Port,
    keep: number,
  ) {
    super(client, object, port, type, keep);
    this.#value = type.default ?? null;
  }

  get value(): any {
    return this.#value;
  }
  get stale(): boolean {
    return this.#isStale;
  }

  // For outputs, which only the owner sets. An input is set through the hub, like everyone else does.

  override set(value: any, { stale = false }: { stale?: boolean } = {}): any {
    if (this.port.startsWith("ins.")) return super.set(value);
    refuse(checkValue(this.type, value), this.ref);
    this.#commit(copyJson(value), stale);
  }

  override patch(change: any): any {
    if (this.port.startsWith("ins.")) return super.patch(change);
    this.#commit(this.#patched(change), this.#isStale);
  }

  /** The hub has saved this value. What an output said then may no longer be true. */
  restore(value: Json): void {
    refuse(checkValue(this.valueType, value), this.ref);
    const isOut = this.port.startsWith("outs.");
    if (!isOut || value !== null) this.#commit(value, isOut);
  }

  // For ins.

  onChange(listener: (value: any, cause: Cause) => void): () => void {
    this.#listeners.add(listener);
    const unheard = this.#unheard;
    this.#unheard = null;
    if (unheard) {
      queueMicrotask(() => {
        if (this.#listeners.has(listener)) this.#tell(new Set([listener]), this.#value, unheard);
      });
    }
    return () => this.#listeners.delete(listener);
  }

  onUpdate(listener: () => void): () => void {
    this.#updateListeners.add(listener);
    return () => this.#updateListeners.delete(listener);
  }

  /** Somebody has set this input, by hand or through a link. */
  receive(message: SetMessage, isInitial = false): void {
    let value: Json;
    if ("patch" in message) {
      value = this.#patched(message.patch);
    } else {
      refuse(checkValue(this.valueType, message.value), this.ref);
      value = message.value;
    }
    const isDefault = value === null && this.type.default !== undefined;
    value ??= this.type.default ?? null;
    const { by, source, stale = false } = message;
    const isMulti = this.type.multi === true && source !== undefined;
    if (isMulti) this.sources.set(source, { value, stale, ...(isDefault && { isDefault }) });
    const wasStale = this.#isStale;
    const isChanged = this.#commit(value, stale) || isMulti;
    const cause = { by, ...(source && { source }), stale };
    if (isChanged) this.#tell(this.#listeners, value, cause);
    if (isChanged && this.#listeners.size === 0 && !isInitial) this.#unheard = cause;
    if (isChanged || wasStale !== stale) this.#tell(this.#updateListeners);
  }

  receiveStale(source: string, stale: boolean): void {
    // A source that has been offline since the link was made is known, but has no value.
    if (this.type.multi) this.sources.set(source, { value: null, ...this.sources.get(source), stale });
    this.#commit(this.#value, stale);
    this.#tell(this.#updateListeners);
  }

  receiveUnlinked(source: string): void {
    this.sources.delete(source);
    this.#commit(this.#value, false);
    this.#tell(this.#updateListeners);
  }

  protected sendCurrent(sub: number): void {
    this.client.send({
      op: "value",
      sub,
      port: this.port,
      seq: this.seq,
      time: this.time,
      value: this.#value,
      ...(this.#isStale && { stale: true }),
    });
  }

  #patched(change: Json): Json {
    const value = applyPatch(this.#value, copyPatch(change));
    refuse(checkPatched(this.type, this.#value, value, change), this.ref);
    return value;
  }

  /** Returns false if the value was the same already. */
  #commit(value: Json, stale: boolean): boolean {
    const update = updateFor(this.#value, value);
    const { sub, port } = this;
    if (!update) {
      if (stale !== this.#isStale && sub !== null) this.client.send({ op: "stale", sub, port, stale });
      this.#isStale = stale;
      return false;
    }
    this.#value = value;
    this.#isStale = stale;
    this.record(value);
    if (sub === null) return true;
    const moment = { sub, port, seq: this.seq, time: this.time, ...(stale && { stale }) };
    if ("patch" in update) this.client.send({ op: "patch", ...moment, patch: update.patch });
    else this.client.send({ op: "value", ...moment, value: update.value });
    return true;
  }

  #tell<A extends unknown[]>(listeners: ReadonlySet<(...args: A) => void>, ...args: A): void {
    for (const listener of [...listeners]) {
      try {
        listener(...args);
      } catch (error) {
        this.client.onWarning(`A listener to ${this.ref} failed: ${(error as Error).stack}`);
      }
    }
  }
}

export class EventPort extends SourcePort {
  emit(data: any = {}): void {
    refuse(checkValue(this.valueType, data ?? {}), this.ref);
    const copy = copyJson(data);
    this.record(copy);
    const { sub, port, seq, time } = this;
    if (sub !== null) this.client.send({ op: "event", sub, port, seq, time, data: copy });
  }

  protected sendCurrent(): void {} // An event has no current value.
}

/** An output that is a stream. An input is received like any other stream, and gives what it is linked to. */
class OwnedStreamPort extends RemotePort {
  readonly source: StreamSource;

  constructor(client: Client, object: string, port: string, type: Port) {
    super(client, object, port);
    this.source = new StreamSource(client, this.ref, type as Extract<Port, { type: "text" }>);
  }

  get isActive(): boolean {
    return this.source.isActive;
  }
  onDemand(listener: (demand: { active: boolean }) => void): () => void {
    return this.source.onDemand(listener);
  }
  write(data: unknown, options?: Parameters<StreamSource["write"]>[1]): void {
    this.source.write(data, options);
  }
}

type CallHandler = (args: any, caller: CallCause) => unknown;

export class OwnedObjectHandle extends RemoteObjectHandle {
  readonly #sourcePorts = new Map<string, SourcePort>();
  readonly #streams = new Map<string, OwnedStreamPort>();
  readonly #handlers = new Map<string, CallHandler>();
  #stopSharing: (() => void) | null = null;
  #moveLast = (): void => {};
  #toggling: Promise<void> = Promise.resolve();
  /** What was found out last, since it is sent in pages. */
  #past: { key: string; moments: Moment[] } | null = null;
  onRemove: (() => void) | null = null;

  constructor(
    client: Client,
    id: string,
    public definition: ResolvedType,
    readonly options: ShareOptions & { key: string },
    stored: StoredValues = {},
  ) {
    super(client, {
      id,
      type: definition.id,
      lineage: definition.lineage,
      name: options.name ?? options.key,
      ...(options.description && { description: options.description }),
      labels: options.labels ?? {},
      parent: options.parent ?? null,
      scope: options.scope ?? "lan",
      online: true,
      offlineSince: null,
      internal: options.internal ?? false,
      created: options.created ?? false,
      persist: options.persist ?? false,
      recorded: [],
      missing: [],
    });
    for (const [name, value] of Object.entries(options.ins ?? {})) {
      const port = `ins.${name}`;
      const by = { client: client.uid };
      this.#value(port).receive({ op: "set", id: 0, object: id, port, value: value as Json, by }, true);
    }
    for (const [name, value] of Object.entries(options.outs ?? {})) this.#value(`outs.${name}`).set(value);
    for (const [port, value] of Object.entries(stored)) {
      try {
        this.#value(port).restore(value);
      } catch (error) {
        client.onWarning(`A saved value is not used: ${(error as Error).message}`);
      }
    }
    for (const port of Object.keys(options.keep ?? {})) this.#source(port);
    this.onRemove = options.onRemove ?? null;
  }

  async share(): Promise<void> {
    const { result, stop, moveLast } = this.client.declare({
      subject: this.id,
      build: () => {
        // As they are now, since the object may have been renamed.
        const { ins: _, outs: __, keep: ___, onRemove: ____, history: _____, ...options } = this.options;
        return { op: "share", type: this.type, ...options };
      },
      onOffline: () => this.goOffline(),
      onResult: ({ object }) => (this.descriptor = object as typeof this.descriptor),
    });
    this.#stopSharing = stop;
    this.#moveLast = moveLast;
    await result;
  }

  async rename({ name, description, labels }: { name?: string; description?: string; labels?: Record<string, string> }): Promise<void> {
    const change = { ...(name !== undefined && { name }), ...(description !== undefined && { description }), ...(labels && { labels }) };
    // Also used when it is shared again, after the connection has been lost.
    Object.assign(this.options, change);
    this.descriptor = { ...this.descriptor, ...change };
    if (!this.descriptor.description) delete this.descriptor.description;
    if (this.client.status !== "online") return;
    await this.client.request({ op: "rename", object: this.id, ...change });
  }

  async retype(type: string): Promise<void> {
    const before = this.definition;
    const after = (await this.client.request({ op: "describe", type })).type as ResolvedType;
    // The hub asks for the new ports before it answers.
    this.definition = after;
    const { object } = await this.client.request({ op: "retype", object: this.id, type }).catch((error) => {
      this.definition = before;
      throw error;
    });
    this.descriptor = object as typeof this.descriptor;
    this.#moveLast(); // Its new type must be registered before it.
    for (const name of this.#sourcePorts.keys()) {
      const [kind, id] = name.split(".", 2) as ["ins" | "outs" | "events", string];
      if (Object.hasOwn(after[kind], id)) continue;
      this.#sourcePorts.delete(name);
      this.forget(name);
    }
  }

  override async remove(): Promise<void> {
    if (!this.#stopSharing) return;
    this.#stopSharing();
    this.#stopSharing = null;
    this.onRemove?.();
    this.goOffline();
    if (this.client.status !== "online") return;
    await this.client.request({ op: "remove", object: this.id });
  }

  goOffline(): void {
    for (const port of this.#sourcePorts.values()) port.stop();
    for (const { source } of this.#streams.values()) source.stop();
  }

  override async describe(): Promise<ResolvedType> {
    return this.definition;
  }

  protected override createPort(name: string): unknown {
    if (this.#isStream(name)) return this.#stream(name);
    if (name.startsWith("callers.")) return this.#caller(name);
    if (!name.startsWith("calls.")) return this.#source(name);
    const call = name.slice("calls.".length);
    if (!own(this.definition.calls, call)) throw this.#unknown(name);
    const handle = (handler: CallHandler) => void this.#handlers.set(call, handler);
    return Object.assign(callHandle(this.client, this.id, name), { handle });
  }

  #caller(port: string) {
    const caller = port.slice("callers.".length);
    if (!own(this.definition.callers, caller)) throw this.#unknown(port);
    const make = async (args: Json = {}) => (await this.client.request({ op: "call.linked", object: this.id, caller, args })).value;
    return Object.assign(make, { ref: `${this.id}#${port}` });
  }

  /** Answers a request from the hub about this object. */
  handle(message: HubMessage): Record<string, unknown> | void | Promise<Record<string, unknown>> {
    switch (message.op) {
      case "subscribe":
        return this.#source(message.ports[0]!).start(message.id);
      case "open":
        if ("channel" in message) this.#stream(message.port).source.start(message.id, message.channel);
        return;
      case "set":
        this.#value(message.port).receive(message);
        return {};
      case "in.stale":
        return this.#value(message.port).receiveStale(message.source, message.stale);
      case "in.unlinked":
        return this.#value(message.port).receiveUnlinked(message.source);
      case "history":
        if (this.#isStream(message.port)) throw new MixionError("no_history", `${message.port} has no history`);
        return this.#readHistory(message);
      case "call":
        return this.#call(message);
      case "remove":
        return this.remove().then(() => ({}));
    }
  }

  /** Returns true if the subscription was to a port of this object. */
  stopSubscription(sub: number): boolean {
    for (const port of this.#sourcePorts.values()) {
      if (port.sub !== sub) continue;
      port.stop();
      return true;
    }
    for (const { source } of this.#streams.values()) {
      if (source.sub !== sub) continue;
      source.stop();
      return true;
    }
    return false;
  }

  async #readHistory({ port, last, from, to, cursor }: HistoryMessage): Promise<Record<string, unknown>> {
    const source = this.#source(port);
    if (source.keep > 0 || !this.options.history) return { ...source.readHistory({ last, from, to, cursor }) };
    const key = JSON.stringify([port, last, from, to]);
    if (!cursor || this.#past?.key !== key) {
      const period = { to: to ?? this.client.now() + 1, ...(from !== undefined && { from }), ...(last !== undefined && { last }) };
      const moments = await this.options.history(port, period);
      if (!moments) throw new MixionError("no_history", `${source.ref} has no history`);
      this.#past = { key, moments };
    }
    const page = readMoments(this.#past!.moments, { last, from, to, cursor });
    if (!page.next) this.#past = null;
    return { ...page };
  }

  async #call({ call, args, by, through, may = [], pass, source }: CallMessage): Promise<Record<string, unknown>> {
    const isToggle = call === "toggle" && this.definition.lineage.includes("Switchable@1");
    const handler = this.#handlers.get(call) ?? (isToggle ? () => this.#toggle() : undefined);
    if (!handler) throw new MixionError("not_implemented", `${this.id} does not handle ${call}`);
    const asker = pass ? new Asker(this.client, pass, by) : undefined;
    const value = await handler(args, { by, may, ...(through && { through }), ...(asker && { asker }), ...(source && { source }) });
    return { value: isPlainObject(value) ? value : {}, ...(asker?.isKept && { keep: true }) };
  }

  /**
   * Sets the input through the hub, like everyone else, so that links to it show what happened.
   * Two that come together must not both see the lamp as off.
   */
  #toggle(): Promise<void> {
    const toggle = async () => {
      const isOn = this.#value("outs.on").value ?? this.#value("ins.on").value ?? false;
      await this.#value("ins.on").set(!isOn);
    };
    const result = this.#toggling.then(toggle);
    this.#toggling = result.catch(() => {});
    return result;
  }

  #value(name: string): ValuePort {
    const port = this.#source(name);
    if (port instanceof ValuePort) return port;
    throw this.#unknown(name);
  }

  #isStream(name: string): boolean {
    const [kind = "", id = ""] = name.split(".", 2);
    const type = kind === "ins" || kind === "outs" ? own(this.definition[kind], id) : undefined;
    return type !== undefined && isStream(type);
  }

  #stream(name: string): OwnedStreamPort {
    let port = this.#streams.get(name);
    if (port) return port;
    if (!this.#isStream(name)) throw this.#unknown(name);
    const [kind, id] = name.split(".", 2) as ["ins" | "outs", string];
    port = new OwnedStreamPort(this.client, this.id, name, this.definition[kind][id]!);
    this.#streams.set(name, port);
    return port;
  }

  #source(name: string): SourcePort {
    let port = this.#sourcePorts.get(name);
    if (port) return port;
    const [kind = "", id = ""] = name.split(".", 2);
    const keep = this.options.keep?.[name] ?? 0;
    if (kind === "ins" || kind === "outs") {
      const type = own(this.definition[kind], id);
      if (!type) throw this.#unknown(name);
      if (isStream(type)) {
        throw new MixionError("invalid_value", `${name} is a stream, which has no value`);
      }
      port = new ValuePort(this.client, this.id, name, type, keep);
    } else {
      const event = kind === "events" ? own(this.definition.events, id) : undefined;
      if (!event) throw this.#unknown(name);
      port = new EventPort(this.client, this.id, name, { type: "struct", fields: event.data }, keep);
    }
    this.#sourcePorts.set(name, port);
    return port;
  }

  #unknown(name: string): MixionError {
    return new MixionError("not_found", `${this.type} has no ${name}`);
  }
}

function refuse(problem: Problem | null, ref: string): void {
  if (problem) throw new MixionError("invalid_value", `${ref} cannot have this value`, [problem]);
}

/** Like copyJson, but the patch may contain null. */
function copyPatch(change: Json): Json {
  return isPlainObject(change) ? copyJson(change as Json) : change;
}
