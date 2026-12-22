// The API that programs use (DESIGN 8).

import {
  Broker,
  type Descriptor,
  type DiscoverQuery,
  type HistoryPage,
  type HistoryQuery,
  type HubMessage,
  type LinkInfo,
  MixionError,
  type Offer,
  parseDefinition,
  randomId,
  type ResolvedType,
  type StoredValues,
  type TypeDef,
  type Wants,
} from "@mixion/core";
import type { Behalf } from "./asker";
import { Client, type Credentials, type Result } from "./client";
import { type KeyStore, memoryKey, storedKey } from "./keys";
import { LiveList } from "./live-list";
import { OwnedObjectHandle, type ShareOptions } from "./owned";
import { RemoteObjectHandle } from "./remote";
import { localTransport, type Transport, webSocketTransport } from "./transport";
import type { Cause, DefinitionOf, OwnedObject, RemoteObject, TypeName, TypeRef } from "./typed";

export interface HubOptions {
  /** The address of a hub, such as "ws://127.0.0.1:7420". Without it, the hub is in this page. */
  url?: string;
  /** Who this program is. Choose a fixed one, since it is a part of the ids of its objects. */
  uid?: string;
  /** Shown to people. */
  name?: string;
  /**
   * What this program wants to do. An administrator sees it when the program connects for the
   * first time: { share: ["acme.Lamp"], use: ["Switchable"] }
   */
  wants?: Wants;
  /** Proves the uid, for programs that are given a key when they start. */
  key?: string | undefined;
  /** Keeps the key that the hub gives. The default is localStorage, or a file in ~/.mixion/keys. */
  keys?: KeyStore;
  /** Use this broker in the same process. For the hub itself, and for tests. */
  broker?: Broker;
  /** Gets problems that no call can report. They are written to the console by default. */
  onWarning?: (text: string) => void;
}

/** A port handle, or its `ref`. */
type Linkable = { readonly ref: string } | string;

/** Runs for each new object, and may return a function that cleans up when it is removed. */
type Factory<D> = (
  object: OwnedObject<D>,
  cause: Pick<Cause, "by">,
) => void | (() => void) | Promise<void | (() => void)>;

/** Answers for ports of others. The error `no_history` lets the owner answer instead. */
type HistoryReader = (
  object: string,
  port: string,
  query: HistoryQuery,
) => HistoryPage | Promise<HistoryPage>;

interface Watchable<T> {
  /** Calls `onFound` for everything there is, and again for what is added or changed. */
  watch(onFound: (item: T) => void, onRemoved?: (item: T) => void): () => void;
}

export class Hub extends Client {
  readonly types: Watchable<ResolvedType> = this.#watchable("types", (found) => found.type!);
  readonly offers: Watchable<Offer> = this.#watchable("offers", (found) => found.offer!);
  readonly links: Watchable<LinkInfo> = this.#watchable("links", (found) => found.link!);
  readonly #owned = new Map<string, OwnedObjectHandle>();
  #historyReader: HistoryReader | null = null;
  /** Ends what this program has said about the history of an object. */
  readonly #provided = new Map<string, () => void>();
  readonly #factories = new Map<string, { create: Factory<any>; options: ShareOptions }>();

  constructor(credentials: Credentials, transport: Transport, onWarning: (text: string) => void) {
    super(credentials, transport, onWarning);
    this.connect();
  }

  /** Registers a type. Use the result in place of the type's id, to get exact types. */
  async defineType<const D extends TypeDef>(def: D): Promise<TypeRef<D>> {
    parseDefinition(def); // Finds mistakes at once, also without a connection.
    const { result } = this.declare({ build: () => ({ op: "type.define", def }) });
    const { type, warnings } = (await result) as {
      type: string;
      warnings: { path: string; message: string }[];
    };
    for (const { path, message } of warnings) this.onWarning(`${type}: ${[path, message].filter(Boolean).join(" ")}`);
    return type as TypeRef<D>;
  }

  async describe(type: string): Promise<ResolvedType> {
    return (await this.request({ op: "describe", type })).type as ResolvedType;
  }

  /** Makes an object available to others, for as long as this program runs. */
  async share<const T extends TypeName>(
    type: T,
    options: ShareOptions = {},
  ): Promise<OwnedObject<DefinitionOf<T>>> {
    const object = await this.#createOwned(type, options);
    await this.#share(object);
    return object as unknown as OwnedObject<DefinitionOf<T>>;
  }

  /**
   * Promises to create objects of a type for others. `factory` is called once for each. With
   * `persist`, the hub saves them. They have all been made again when this resolves.
   */
  async offer<const T extends TypeName>(
    type: T,
    { keep, persist, ...options }: { label?: string; category?: string } & Pick<ShareOptions, "keep" | "persist">,
    factory: Factory<DefinitionOf<T>>,
  ): Promise<{ remove(): Promise<void> }> {
    this.#factories.set(type, { create: factory as Factory<any>, options: { ...(keep && { keep }), ...(persist && { persist }) } });
    const { result, stop } = this.declare({
      subject: `offer ${type}`,
      build: () => ({ op: "offer", type, ...options }),
    });
    await result;
    return {
      remove: async () => {
        stop();
        this.#factories.delete(type);
        await this.request({ op: "offer.remove", type });
      },
    };
  }

  /** Asks somebody who offers the type to create an object. With `as`, it is done for somebody else. */
  async create<const T extends TypeName>(
    type: T,
    { as: behalf, ...options }: Omit<ShareOptions, "keep" | "scope" | "created" | "onRemove"> & { as?: Behalf | undefined } = {},
  ): Promise<RemoteObject<DefinitionOf<T>>> {
    const message = { op: "create", type, ...options, ...behalf?.behalf } as const;
    const { object } = await this.request(message as Parameters<Client["request"]>[0]);
    return new RemoteObjectHandle(this, object as Descriptor) as unknown as RemoteObject<DefinitionOf<T>>;
  }

  /** Finds objects of a type, now and later. "Lamp" matches every version, and "*" everything. */
  discover<const T extends TypeName>(
    type: T,
    query: Omit<DiscoverQuery, "type" | "object"> & { id?: string } = {},
  ): Discovery<DefinitionOf<T>> {
    return new Discovery(this, type, query);
  }

  /** The handle for an object whose id is known. It works once the object is online. */
  object<const T extends TypeName = string & {}>(id: string, type?: T): RemoteObject<DefinitionOf<T>> {
    const descriptor: Descriptor = {
      id,
      type: type ?? "",
      lineage: [],
      name: id,
      labels: {},
      parent: null,
      scope: "lan",
      online: true,
      offlineSince: null,
      internal: false,
      created: false,
      persist: false,
      recorded: [],
      missing: [],
    };
    return new RemoteObjectHandle(this, descriptor) as unknown as RemoteObject<DefinitionOf<T>>;
  }

  /** Connects an output to an input, or an event to a call. It lasts until it is removed. */
  async link(from: Linkable, to: Linkable, { as: behalf, ...options }: { exclusive?: boolean; as?: Behalf | undefined } = {}): Promise<LinkHandle> {
    const refOf = (port: Linkable) => (typeof port === "string" ? port : port.ref);
    const { link } = await this.request({ op: "link", from: refOf(from), to: refOf(to), ...options, ...behalf?.behalf });
    return new LinkHandle(this, link as LinkInfo);
  }

  async unlink(id: string): Promise<void> {
    await this.request({ op: "unlink", link: id });
  }

  /**
   * Answers for the history of ports that others own, which needs the permission `record`. The
   * result is a function that tells the hub which ports of an object this program has. It is told
   * again after a lost connection. With no ports, this program has nothing more about the object.
   */
  provideHistory(read: HistoryReader): (object: string, ports: string[]) => Promise<void> {
    this.#historyReader = read;
    return async (object, ports) => {
      this.#provided.get(object)?.();
      const { result, stop } = this.declare({ build: () => ({ op: "history.provide", object, ports }) });
      this.#provided.set(object, stop);
      await result;
      if (ports.length > 0 || this.#provided.get(object) !== stop) return;
      stop();
      this.#provided.delete(object);
    };
  }

  /** Objects of this program must also stop what they do. */
  override async removeObject(id: string): Promise<void> {
    const owned = this.#owned.get(id);
    if (owned) return owned.remove();
    await super.removeObject(id);
  }

  protected handle(message: HubMessage): Result | void | Promise<Result | void> {
    if (message.op === "create") return this.#onCreate(message);
    if (message.op === "type.changed") {
      for (const object of this.#owned.values()) if (object.type === message.type.id) object.definition = message.type;
      return;
    }
    if (message.op === "stop") {
      for (const object of this.#owned.values()) if (object.stopSubscription(message.sub)) return;
      return;
    }
    if (!("object" in message)) {
      throw new MixionError("not_implemented", `The message "${message.op}" is not known`);
    }
    const object = this.#owned.get(message.object as string);
    if (message.op === "history" && this.#provided.has(message.object) && this.#historyReader) {
      const { object: id, port, last, from, to, cursor } = message;
      const query = { last, from, to, cursor } as HistoryQuery;
      return Promise.resolve(this.#historyReader(id, port, query)).then((page) => ({ ...page }));
    }
    if (object) return object.handle(message);
    // The object was removed while the message was on its way. Only these need an answer.
    if (!["set", "call", "history", "remove"].includes(message.op)) return;
    throw new MixionError("not_found", `There is no object ${message.object}`);
  }

  protected onConnectionLost(): void {
    for (const object of this.#owned.values()) object.goOffline();
  }

  async #createOwned(type: string, options: ShareOptions) {
    const { persist, key = `tmp-${randomId()}` } = options;
    if (persist && !options.key) throw new MixionError("invalid_value", "A persistent object needs a key");
    const definition = await this.describe(type);
    const stored = persist ? await this.request({ op: "stored", key }) : {};
    const values = (stored.values ?? {}) as StoredValues;
    return new OwnedObjectHandle(this, `${this.uid}/${key}`, definition, { ...options, key }, values);
  }

  async #share(object: OwnedObjectHandle): Promise<void> {
    if (this.#owned.has(object.id)) {
      throw new MixionError("object_exists", `${object.id} is already shared`);
    }
    this.#owned.set(object.id, object);
    const { onRemove } = object;
    object.onRemove = () => {
      this.#owned.delete(object.id);
      onRemove?.();
    };
    try {
      await object.share();
    } catch (error) {
      this.#owned.delete(object.id);
      throw error;
    }
  }

  async #onCreate(message: Extract<HubMessage, { op: "create" }>): Promise<Result> {
    const { op: _, id: __, type, by, ...options } = message;
    const factory = this.#factories.get(type);
    if (!factory) throw new MixionError("not_found", `${this.uid} does not offer ${type}`);
    // After a lost connection, the hub asks for objects that are about to be shared again.
    const existing = this.#owned.get(`${this.uid}/${options.key}`);
    if (existing && options.persist) return { object: existing.id };
    const object = await this.#createOwned(type, { ...factory.options, ...options, created: true });
    // The factory runs first, so that everything is in place when others see the object.
    const cleanUp = await factory.create(object as unknown as OwnedObject<any>, { by });
    if (cleanUp) object.onRemove = cleanUp;
    try {
      await this.#share(object);
    } catch (error) {
      cleanUp?.();
      throw error;
    }
    return { object: object.id };
  }

  #watchable<T extends { id: string }>(
    topic: "types" | "offers" | "links",
    read: ConstructorParameters<typeof LiveList<T>>[2],
  ): Watchable<T> {
    return {
      watch: (onFound, onRemoved) => {
        const handlers = { onAdded: onFound, onChanged: onFound, ...(onRemoved && { onRemoved }) };
        const list = new LiveList<T>(this, { op: "watch", topic }, read, handlers);
        return () => list.stop();
      },
    };
  }
}

type DiscoveryEvent = "added" | "changed" | "removed";

export class Discovery<D = unknown> {
  readonly #handles = new Map<string, RemoteObjectHandle>();
  readonly #listeners = { added: new Set(), changed: new Set(), removed: new Set() } as Record<
    DiscoveryEvent,
    Set<(object: RemoteObject<D>) => void>
  >;
  readonly #list: LiveList<Descriptor>;
  /** Resolves when all objects that exist now have been found. */
  readonly ready: Promise<void>;

  constructor(hub: Hub, type: string, { id, ...query }: Omit<DiscoverQuery, "type" | "object"> & { id?: string }) {
    const tell = (event: DiscoveryEvent, object: RemoteObjectHandle) => {
      for (const listener of [...this.#listeners[event]]) {
        listener(object as unknown as RemoteObject<D>);
      }
    };
    this.#list = new LiveList(
      hub,
      { op: "discover", type, ...query, ...(id && { object: id }) },
      (found) => found.object!,
      {
        onAdded: (descriptor) => {
          const object = new RemoteObjectHandle(hub, descriptor);
          this.#handles.set(descriptor.id, object);
          tell("added", object);
        },
        onChanged: (descriptor) => {
          const object = this.#handles.get(descriptor.id)!;
          object.descriptor = descriptor;
          tell("changed", object);
        },
        onRemoved: ({ id }) => {
          const object = this.#handles.get(id)!;
          this.#handles.delete(id);
          object.descriptor = { ...object.descriptor, online: false };
          tell("removed", object);
        },
      },
      (descriptor) => ({ ...descriptor, online: false }),
    );
    this.ready = this.#list.ready;
  }

  get objects(): RemoteObject<D>[] {
    return [...this.#handles.values()] as unknown as RemoteObject<D>[];
  }

  /** For "added", also reports the objects that have already been found. */
  on(event: DiscoveryEvent, listener: (object: RemoteObject<D>) => void): this {
    this.#listeners[event].add(listener);
    if (event === "added") for (const object of this.objects) listener(object);
    return this;
  }

  stop(): void {
    this.#list.stop();
  }
}

export class LinkHandle {
  constructor(
    readonly hub: Hub,
    readonly info: LinkInfo,
  ) {}

  get id(): string {
    return this.info.id;
  }

  /** "problem" reports each new problem, and "changed" everything, also when it is solved. */
  on(event: "problem" | "changed", listener: (info: any) => void): () => void {
    return this.hub.links.watch((info) => {
      if (info.id !== this.id) return;
      if (event === "changed") listener(info);
      else if (info.problem) listener(info.problem);
    });
  }

  remove(): Promise<void> {
    return this.hub.unlink(this.id);
  }
}

export function createHub(options: HubOptions = {}): Hub {
  const onWarning = options.onWarning ?? ((text) => console.warn(`[mixion] ${text}`));
  const transport = options.url
    ? webSocketTransport(options.url)
    : localTransport(options.broker ?? new Broker({ onWarning }));
  const uid = options.uid ?? (options.url ? storedUid() : "page");
  const { url, key, name = uid, wants } = options;
  const keys = url && !key ? (options.keys ?? storedKey(url, uid)) : memoryKey(key);
  return new Hub({ uid, name, keys, wants }, transport, onWarning);
}

/** Asks the Host that served this page for the address of the hub. */
export async function findHub(): Promise<string> {
  const response = await fetch("/mixion.json");
  if (!response.ok) throw new Error("This page was not served by a MiXion Host");
  return (await response.json()).hub;
}

/** Browsers cannot read their MAC address, so each gets a random UID and keeps it. */
function storedUid(): string {
  const key = "mixion.uid";
  if (typeof localStorage === "undefined") return `program-${randomId()}`;
  const uid = localStorage.getItem(key) ?? `browser-${randomId()}`;
  localStorage.setItem(key, uid);
  return uid;
}
