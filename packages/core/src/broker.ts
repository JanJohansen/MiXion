// Brings clients together: it knows all types, objects, offers and links, and passes values,
// events, calls and requests between their owners and users. The hub runs a broker for the
// network, and a page without a hub runs one for itself.
//
// Messages come from other machines, so every field is checked before it is used.

import { type ErrorCode, MixionError, type Problem } from "./errors";
import { Feed, type Outlet, type Receiver, Subscriber } from "./feeds";
import { Keeper, keptPorts, type StoredValues } from "./keeper";
import { LinkTypes, type PortRef } from "./link-types";
import { Link, type LinkContext, type StoredLink, type Target, type Unnumbered } from "./links";
import { compareShared } from "./merge";
import { parseDefinition } from "./parse";
import { applyPatch } from "./patch";
import {
  type Action,
  ACTIONS,
  type AuditEntry,
  EVERYTHING,
  type Flag,
  flagsOf,
  isPermitted,
  missingToShare,
  parsePermissions,
  type Permissions,
} from "./permissions";
import {
  type ClientMessage,
  type Descriptor,
  type DiscoverQuery,
  type Found,
  type HubMessage,
  type Identity,
  type Labels,
  type Offer,
  PROTOCOL_VERSION,
  splitPortRef,
  type WatchTopic,
} from "./protocol";
import { TypeRegistry } from "./registry";
import { typeId } from "./resolve";
import {
  type Definition,
  type Field,
  isStream,
  type Json,
  PORT_KINDS,
  type PortType,
  type ResolvedType,
  type TypeDef,
  type TypeId,
} from "./types";
import { StreamOutlet, type StreamSink, Streams } from "./streams";
import { isEqual, isPlainObject, own, type PlainObject } from "./util";
import { checkPatched, checkValue } from "./values";

declare function setTimeout(run: () => void, ms: number): unknown;
declare function clearTimeout(timer: unknown): void;

/** The transport to one client. */
export interface Connection {
  send(message: HubMessage): void;
  /** True if much is waiting to be sent. Call `session.drain()` when that is over. */
  isCongested?(): boolean;
  /** Called when the broker ends the session. */
  close?(code: ErrorCode, message: string): void;
  /** Where the client is, for people to read. */
  readonly address?: string;
  /** A part of the same program, which needs no approval. */
  readonly isTrusted?: boolean;
}

/** Decides who may use the broker. Without one, everybody may do everything. */
export interface Gate {
  /** A client has connected. It is let in with `admit`, or told to wait with `wait`. */
  enter(session: Session, hello: { key: string | undefined; wants: Permissions }): void;
  leave(session: Session): void;
  /** Throws if the code is wrong. */
  setUp(session: Session, code: string): void;
  permissionsOf(identity: Identity): Permissions;
  /** A client wants to share types that it may not. Says if an administrator will be asked. */
  ask(session: Session, types: string[]): "awaiting_approval" | "denied";
  /** Whether this object, such as an agent, has permissions of its own. */
  isAgent?(object: string): boolean;
  /** Somebody has given a mandate, or one has ended. */
  mandatesChanged?(): void;
  /** The object is gone for good. */
  forget?(object: string): void;
}

/** Lets an object of a client do things for somebody when they do not ask any more (DESIGN 12.3). */
export interface StoredMandate {
  object: string;
  by: Identity;
  time: number;
}

/** Persistent objects also remember who made them, if it was not their owner. */
export type StoredObject = Descriptor & { createdBy?: Identity };

/** One client, such as the Recorder, has the history of these ports of an object. */
export interface StoredRecording {
  object: string;
  by: string;
  ports: string[];
}

/**
 * What must survive a restart (DESIGN 13): links, persistent objects, objects with recorded
 * history, and the objects and types that they involve.
 */
export interface StoredState {
  types: Definition[];
  objects: StoredObject[];
  links: StoredLink[];
  /** Whose history somebody keeps. */
  recorded?: StoredRecording[];
  mandates?: StoredMandate[];
  /** By object. `snapshot()` leaves them out, since `storedValues()` gives them one by one. */
  values?: Record<string, StoredValues>;
}

/** A program that makes many by mistake must not fill the disk. */
const MAX_PERSISTENT = 1000;

export interface BrokerOptions {
  stored?: StoredState;
  gate?: Gate;
  onAudit?: (entry: AuditEntry) => void;
  /** Called when `snapshot()` has something new. */
  onStoredChange?: () => void;
  /** Called when `storedValues(object)` has changed. This can be often. */
  onValuesChange?: (object: string) => void;
  onWarning?: (text: string) => void;
  /** The highest update rate for values to one subscriber. */
  maxHz?: number;
  removeAfterMs?: number;
  requestTimeoutMs?: number;
}

interface ObjectEntry {
  descriptor: Descriptor;
  /** The owner, or null while it is offline. */
  session: Session | null;
  removeTimer: unknown;
  /** For persistent objects. */
  keeper?: Keeper | null;
  createdBy?: Identity;
}

/** A client that answers for the history of some ports of an object. */
interface Recording {
  ports: string[];
  /** Null while the client is away. */
  session: Session | null;
}

type SendFound = (op: "added" | "changed" | "removed", found: Found) => void;

/** One client's subscription to one port. */
interface PortSubscription {
  session: Session;
  object: string;
  port: string;
  subscriber: Subscriber;
  /** Null while the client may not read the object. */
  feed: Feed | null;
}

/** Who is behind something, and the client that does it for them, if it is not their own. */
interface Actor {
  by: Identity;
  through?: Identity;
  /** The object that it is done in the name of, if nobody asks now. */
  mandate?: string;
}

const nameOf = ({ client, user, agent }: Identity) => (agent ? `${agent}, for ${user ?? client},` : (user ?? client));

const UID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const KEY = /^[^\s#]{1,200}$/;

export class Broker {
  readonly types = new TypeRegistry();
  readonly #linkTypes = new LinkTypes(this.types.isA);
  readonly #sessions = new Set<Session>();
  readonly #objects = new Map<string, ObjectEntry>();
  readonly #offers = new Map<string, { offer: Offer; session: Session }>();
  readonly #links = new Map<string, Link>();
  /** By object, and then by the uid of the client that has the history. */
  readonly #recordings = new Map<string, Map<string, Recording>>();
  readonly #feeds = new Map<string, Feed>();
  readonly #discoveries = new Set<Discovery>();
  readonly #watchers = new Set<Watcher>();
  readonly #subscriptions = new Set<PortSubscription>();
  readonly streams = new Streams({
    ownerOf: (object, port) => {
      const entry = this.#objects.get(object);
      return entry?.session && !entry.descriptor.missing.includes(port) ? entry.session : null;
    },
    typeOf: (ref) => this.#typeOf(ref),
    sourceOf: (ref) => {
      if (!ref.includes("#ins.")) return ref;
      return this.#linksTo(ref).find(({ info }) => !info.problem)?.from ?? null;
    },
    mayRead: (by, object) => this.#mayRead(by, object),
  });
  /** Who has asked which client to do something for them (DESIGN 12.3). */
  readonly #passes = new Map<string, { by: Identity; holder: Session }>();
  /** By object. */
  readonly #mandates = new Map<string, StoredMandate>();
  readonly #options: BrokerOptions;
  readonly #linkContext: LinkContext;

  constructor(options: BrokerOptions = {}) {
    this.#options = options;
    this.#linkContext = {
      target: (object) => this.#objects.get(object)?.session ?? null,
      typeOf: (ref) => this.#typeOf(ref),
      fieldsOf: (ref) => {
        const type = this.#typeOf(ref);
        return type?.type === "struct" ? type.fields : undefined;
      },
      call: (target, message) => this.#callOwner(target as Session, message),
      setOnce: (link, target, value) =>
        this.#override(link.to, () =>
          target.request({ op: "set", ...link.target, value, ...link.behind, source: link.from }),
        ),
      onChange: (link) => {
        if (this.#links.has(link.stored.id)) this.#notify("links", link.stored.id, { link: link.info });
      },
    };
    if (options.stored) this.#restore(options.stored);
  }

  connect(connection: Connection): Session {
    return new Session(this, connection);
  }

  get stats(): { clients: number; objects: number; links: number } {
    return { clients: this.#sessions.size, objects: this.#objects.size, links: this.#links.size };
  }

  clients(): { uid: string; name: string; since: number }[] {
    return [...this.#sessions].map(({ uid, name, since }) => ({ uid, name, since }));
  }

  close(): void {
    for (const session of [...this.#sessions]) session.close();
    for (const entry of this.#objects.values()) clearTimeout(entry.removeTimer);
  }

  warn(text: string): void {
    this.#options.onWarning?.(text);
  }

  get requestTimeoutMs(): number {
    return this.#options.requestTimeoutMs ?? 30_000;
  }

  // --- Sessions ---

  addSession(session: Session): void {
    for (const other of [...this.#sessions]) {
      // The same program again: its old connection was lost, but nobody has noticed yet.
      if (other.uid === session.uid && other.instance === session.instance) other.close();
    }
    this.#sessions.add(session);
  }

  removeSession(session: Session): void {
    this.#sessions.delete(session);
    for (const [pass, { holder }] of this.#passes) if (holder === session) this.#passes.delete(pass);
    for (const [id, { session: owner }] of [...this.#offers]) {
      if (owner !== session) continue;
      this.#offers.delete(id);
      this.#notify("offers", id, null);
    }
    for (const recordings of this.#recordings.values()) {
      for (const recording of recordings.values()) if (recording.session === session) recording.session = null;
    }
    for (const entry of [...this.#objects.values()]) {
      if (entry.session === session) this.#goOffline(entry);
    }
  }

  // --- Permissions ---

  get gate(): Gate | undefined {
    return this.#options.gate;
  }

  permissionsOf(identity: Identity): Permissions {
    return this.gate?.permissionsOf(identity) ?? EVERYTHING;
  }

  #flagsOf(identity: Identity): Flag[] {
    return flagsOf(this.permissionsOf(identity));
  }

  /** Everybody may use their own objects. */
  #may(by: Identity, action: Action, { id, lineage }: Pick<Descriptor, "id" | "lineage">): boolean {
    const isOwn = !by.agent && id.startsWith(`${by.client}/`);
    return isOwn || isPermitted(this.permissionsOf(by), action, lineage, this.types);
  }

  #require(by: Identity, action: Action, object: Pick<Descriptor, "id" | "lineage">): void {
    if (this.#may(by, action, object)) return;
    throw new MixionError("denied", `${nameOf(by)} may not ${action} ${object.id}`);
  }

  /** Who does this: the client itself, or somebody who has asked it to. */
  #actor(session: Session, { pass, mandate, agent }: PlainObject): Actor {
    if (mandate !== undefined) {
      const given = this.#mandates.get(mandate as string);
      const isTheirs = given?.object.startsWith(`${session.identity.client}/`);
      if (isTheirs) return { by: given!.by, through: session.identity, mandate: given!.object };
      throw new MixionError("denied", `${mandate} has no permissions now`);
    }
    if (pass === undefined) return { by: session.identity };
    const found = this.#passes.get(pass as string);
    if (found?.holder === session) {
      const isAgent = typeof agent === "string" && this.gate?.isAgent?.(agent);
      return { by: isAgent ? { ...found.by, agent } : found.by, through: session.identity };
    }
    throw new MixionError("denied", "Nobody is asking for this any more, so it must be asked for again");
  }

  /** Such as a node in a flow. */
  #isInside(object: string, parent: string): boolean {
    const seen = new Set<string>();
    for (let id: string | null | undefined = object; id && !seen.has(id); ) {
      seen.add(id);
      id = this.#objects.get(id)?.descriptor.parent;
      if (id === parent) return true;
    }
    return false;
  }

  /** Why not, or null. Both must be allowed to: the one who asked, and the client that does it for them. */
  #refusal({ by, through, mandate }: Actor, action: Action, object: Pick<Descriptor, "id" | "lineage">): string | null {
    if (mandate && this.#isInside(object.id, mandate)) return null;
    if (through && !isPermitted(this.permissionsOf(through), "act", object.lineage, this.types)) {
      return `${through.client} may not act for others with ${object.id}`;
    }
    return this.#may(by, action, object) ? null : `${nameOf(by)} may not ${action} ${object.id}`;
  }

  #requireActor(actor: Actor, action: Action, object: Pick<Descriptor, "id" | "lineage">): void {
    const refusal = this.#refusal(actor, action, object);
    if (refusal) throw new MixionError("denied", refusal);
  }

  /**
   * The objects with which the one who asked may do this, or the types that they may create. Others are
   * left out, also if they do not exist.
   */
  may(session: Session, message: PlainObject): string[] {
    if (message.mandate === undefined) text(message, "pass");
    const actor = this.#actor(session, message);
    const action = message.action as Action;
    if (!ACTIONS.includes(action)) invalid("action", "is not known");
    return texts(message, "objects").filter((id) => {
      const object = this.#objects.get(id)?.descriptor;
      if (object) return !this.#refusal(actor, action, object);
      const type = action === "create" && this.types.get(id);
      if (!type) return false;
      const offer = [...this.#offers.values()].find(({ offer }) => offer.type === id)?.offer;
      return !this.#refusal(actor, action, { id: offer?.id ?? id, lineage: type.lineage });
    });
  }

  /** The one who asks lets an object of the client go on doing things for them. */
  giveMandate(session: Session, message: PlainObject): void {
    const object = text(message, "object");
    if (this.#object(object).session !== session) {
      throw new MixionError("denied", `Only the owner of ${object} can get a mandate for it`);
    }
    const { by } = this.#actor(session, { pass: text(message, "pass"), agent: message.agent });
    this.#mandates.set(object, { object, by, time: Date.now() });
    const links = this.#linksWith(object);
    for (const link of links) {
      link.stored.createdBy = by;
      this.#notify("links", link.stored.id, { link: link.info });
    }
    this.#mandateChanged(links);
  }

  endMandate(by: Identity, object: string): void {
    if (!this.#mandates.delete(object)) throw new MixionError("not_found", `${object} has no mandate`);
    this.audit(by, "end mandate", object);
    this.#mandateChanged(this.#linksWith(object));
  }

  mandates(): StoredMandate[] {
    return [...this.#mandates.values()];
  }

  #linksWith(mandate: string): Link[] {
    return [...this.#links.values()].filter(({ stored }) => stored.mandate === mandate);
  }

  #mandateChanged(links: Link[]): void {
    this.#recheckLinks(links);
    this.#storedChange();
    this.gate?.mandatesChanged?.();
  }

  endPass(session: Session, pass: string): void {
    if (this.#passes.get(pass)?.holder === session) this.#passes.delete(pass);
  }

  /** The owner can act for the caller until it has answered, or for longer if it says so. */
  async #callOwner(
    owner: Session,
    { by, through, mandate: _, ...message }: Actor & { object: string; call: string; args: Json; source?: string },
  ): Promise<PlainObject> {
    const { act } = this.permissionsOf(owner.identity);
    const pass = act.length > 0 ? randomId() : null;
    if (pass) this.#passes.set(pass, { by, holder: owner });
    // What nobody may do through a client, it cannot pass on either.
    const limit = through && this.#flagsOf(through);
    const may = this.#flagsOf(by).filter((flag) => !limit || limit.includes(flag));
    let isKept = false;
    const type = this.types.get(this.#object(message.object).descriptor.type);
    const { seconds } = (type && own(type.calls, message.call)) ?? {};
    try {
      const result = await owner.request({ op: "call", ...message, by, may, ...(through && { through }), ...(pass && { pass }) }, seconds && seconds * 1000);
      isKept = result.keep === true;
      return result;
    } finally {
      if (pass && !isKept) this.#passes.delete(pass);
    }
  }

  #mayRead(by: Identity, object: string): boolean {
    // An object that is not known can have any type.
    const { lineage } = this.#objects.get(object)?.descriptor ?? { lineage: [] };
    return this.#may(by, "read", { id: object, lineage });
  }

  #requireShare(session: Session, type: ResolvedType): void {
    const missing = missingToShare(this.permissionsOf(session.identity), type.lineage, this.types);
    const isAllowed = isPermitted(this.permissionsOf(session.identity), "share", type.lineage, this.types);
    if (isAllowed) return;
    const code = missing.length > 0 ? this.gate!.ask(session, missing) : "denied";
    const reason = code === "denied" ? "may not" : "must be approved before it can";
    throw new MixionError(code, `${session.uid} ${reason} share ${missing.join(" and ") || type.id}`);
  }

  /** Must be called when the permissions of a client or an agent have changed. They apply at once. */
  permissionsChanged(who: string): void {
    const isConcerned = ({ client, agent }: Identity) => client === who || agent === who;
    const mayShare = (identity: Identity, type: TypeId) =>
      isPermitted(this.permissionsOf(identity), "share", this.types.get(type)!.lineage, this.types);

    for (const entry of [...this.#objects.values()]) {
      const { session, descriptor } = entry;
      if (!session || !isConcerned(session.identity) || mayShare(session.identity, descriptor.type)) continue;
      this.#goOffline(entry);
      session.send({ op: "withdrawn", object: descriptor.id });
    }
    for (const [id, { offer, session }] of [...this.#offers]) {
      if (!isConcerned(session.identity) || mayShare(session.identity, offer.type)) continue;
      this.#offers.delete(id);
      this.#notify("offers", id, null);
      session.send({ op: "withdrawn", offer: offer.type });
    }
    for (const discovery of this.#discoveries) {
      for (const { descriptor } of this.#objects.values()) discovery.update(descriptor);
    }
    for (const watcher of this.#watchers) this.#fill(watcher);
    for (const subscription of this.#subscriptions) this.#refreshSubscription(subscription);
    this.streams.refresh(({ session }) => isConcerned(session.identity));
    this.#recheckLinks([...this.#links.values()].filter(({ stored: { createdBy, through } }) => isConcerned(createdBy) || (through && isConcerned(through))));
    for (const session of this.#sessions) {
      if (!isConcerned(session.identity)) continue;
      session.send({ op: "permissions", permissions: this.permissionsOf(session.identity) });
    }
  }

  /** Ends all connections of a client, for example because its key no longer works. */
  disconnect(client: string): void {
    for (const session of [...this.#sessions]) if (session.identity.client === client) session.close();
  }

  audit(by: Identity, action: string, target: string, detail?: string, through?: Identity): void {
    this.#options.onAudit?.({ by, ...(through && { through }), action, target, ...(detail && { detail }) });
  }

  // --- Types ---

  define(session: Session, def: unknown) {
    const given = parseDefinition(def);
    const { status, type, changed, warnings } = this.types.define(def as TypeDef, this.#textsFor(session, typeId(given)));
    session.definitions.set(type.id, given);
    if (status === "merged") {
      // Its owner must know the new ports before anybody can ask for them.
      const own = new Set([...this.#objects.values()].filter((entry) => entry.session === session).map(({ descriptor }) => descriptor.type));
      for (const id of changed) if (own.has(id)) session.send({ op: "type.changed", type: this.types.get(id)! });
      for (const entry of this.#objects.values()) {
        if (!changed.includes(entry.descriptor.type)) continue;
        this.#refreshDescriptor(entry);
        this.#refreshKeeper(entry);
      }
      this.#storedChange();
    }
    for (const id of changed) {
      this.#notify("types", id, { type: this.types.get(id)! });
    }
    return { type: type.id, status, warnings };
  }

  /** The texts of a type stay while another client that may share it, and has registered it, is connected (DESIGN 4.5). */
  #textsFor(session: Session, id: TypeId): "keep" | "replace" {
    const { lineage } = this.types.get(id) ?? { lineage: [id] };
    const mayShare = ({ identity }: Session) => isPermitted(this.permissionsOf(identity), "share", lineage, this.types);
    const isOther = (other: Session) => other.uid !== session.uid && other.definitions.has(id);
    return mayShare(session) && ![...this.#sessions].some((other) => isOther(other) && mayShare(other)) ? "replace" : "keep";
  }

  describe(session: Session, query: { type?: TypeId; object?: string }): ResolvedType {
    if (query.object === undefined) {
      const type = this.types.get(query.type ?? "");
      if (!type) throw new MixionError("type_unknown", `The type ${query.type} is not registered`);
      return type;
    }
    const { descriptor } = this.#object(query.object);
    this.#require(session.identity, "read", descriptor);
    const type = this.types.get(descriptor.type)!;
    const resolved = (kind: "ins" | "outs") =>
      Object.fromEntries(
        Object.keys(type[kind]).map((name) => [
          name,
          this.#linkTypes.typeOf({ object: descriptor.id, type, port: `${kind}.${name}` })!,
        ]),
      );
    return { ...type, ins: resolved("ins"), outs: resolved("outs") };
  }

  // --- Objects ---

  share(session: Session, message: PlainObject): Descriptor {
    const key = text(message, "key");
    if (!KEY.test(key)) invalid("key", "must not contain spaces or #");
    const type = this.types.get(text(message, "type"));
    if (!type) throw new MixionError("type_unknown", `The type ${message.type} is not registered`);
    this.#requireShare(session, type);

    const id = `${session.uid}/${key}`;
    const existing = this.#objects.get(id);
    if (existing?.session) throw new MixionError("object_exists", `${id} is already shared`);

    const scope = optional(message, "scope", text) ?? "lan";
    if (scope !== "lan" && scope !== "public") invalid("scope", 'must be "lan" or "public"');
    const persist = message.persist === true;
    if (persist && !existing?.keeper) this.#requireSpace(session.uid);
    const descriptor: Descriptor = {
      id,
      type: type.id,
      lineage: type.lineage,
      name: optional(message, "name", text) ?? key,
      ...descriptionIn(message),
      labels: optional(message, "labels", labels) ?? {},
      parent: optional(message, "parent", text) ?? null,
      scope,
      online: true,
      offlineSince: null,
      internal: message.internal === true,
      created: message.created === true,
      persist,
      recorded: this.#recordedPorts(id),
      missing: this.#missing(type, session),
    };
    const entry: ObjectEntry = existing ?? { descriptor, session, removeTimer: null };
    const before = existing?.descriptor;
    entry.descriptor = descriptor;
    entry.session = session;
    clearTimeout(entry.removeTimer);
    entry.removeTimer = null;
    this.#objects.set(id, entry);
    this.#announce(descriptor);

    if (before?.type !== descriptor.type) {
      this.#recheckLinks(this.#linksOf(id));
      // Only now is it known who may read it.
      for (const subscription of this.#subscriptions) {
        if (subscription.object === id) this.#refreshSubscription(subscription);
      }
    }
    for (const feed of this.#feeds.values()) {
      if (feed.object === id) this.#startFeed(feed);
    }
    this.streams.objectOnline(id);
    for (const link of this.#linksOf(id)) {
      if (link.target.object === id) link.refresh();
    }
    this.#refreshKeeper(entry);
    const isStored = before !== undefined || persist;
    if (isStored && !isEqual({ ...before, online: true, offlineSince: null }, descriptor)) this.#storedChange();
    return descriptor;
  }

  /** Only for the owner, who knows what the object is called and is for. Links and subscriptions are kept. */
  rename(session: Session, message: PlainObject): Descriptor {
    const entry = this.#object(text(message, "object"));
    const { descriptor: before } = entry;
    if (entry.session !== session) throw new MixionError("denied", `${before.id} can only be renamed by its owner`);
    const { description: _, ...rest } = before;
    const descriptor: Descriptor = {
      ...((message.description ?? null) === null ? before : { ...rest, ...descriptionIn(message) }),
      name: optional(message, "name", text) ?? before.name,
      labels: optional(message, "labels", labels) ?? before.labels,
    };
    if (isEqual(before, descriptor)) return before;
    entry.descriptor = descriptor;
    this.#announce(descriptor);
    this.#storedChange();
    return descriptor;
  }

  /** Only for the owner. What both types have goes on as before (DESIGN 7.4). */
  retype(session: Session, message: PlainObject): Descriptor {
    const entry = this.#object(text(message, "object"));
    const { id, type: before } = entry.descriptor;
    if (entry.session !== session) throw new MixionError("denied", `${id} can only get another type from its owner`);
    const type = this.types.get(text(message, "type"));
    if (!type) throw new MixionError("type_unknown", `The type ${message.type} is not registered`);
    this.#requireShare(session, type);
    const old = this.types.get(before)!;
    const problems = compareShared(old, type);
    for (const port of ["ins", "outs"].flatMap((kind) => Object.keys(old[kind as "ins"]).map((name) => `${kind}.${name}`))) {
      if (isStreamPort(old, port) && !hasPort(type, port)) problems.push({ path: port, message: "is a stream, which must stay" });
    }
    if (problems.length > 0) throw new MixionError("type_conflict", `${id} cannot become ${type.id}`, problems);

    const descriptor = { ...entry.descriptor, type: type.id, lineage: type.lineage, missing: this.#missing(type, session) };
    const isChanged = !isEqual(entry.descriptor, descriptor);
    entry.descriptor = descriptor;
    if (isChanged) this.#announce(descriptor);
    for (const feed of this.#feeds.values()) {
      if (feed.object !== id) continue;
      if (!hasPort(type, feed.port)) this.#stopFeed(feed, session);
      else this.#startFeed(feed);
    }
    this.#recheckLinks(this.#linksOf(id));
    for (const subscription of this.#subscriptions) {
      if (subscription.object === id) this.#refreshSubscription(subscription);
    }
    this.#refreshKeeper(entry);
    if (isChanged) this.#storedChange();
    return descriptor;
  }

  // --- Persistent objects ---

  #requireSpace(uid: string): void {
    const isOfThis = ({ descriptor, keeper }: ObjectEntry) => keeper && descriptor.id.startsWith(`${uid}/`);
    if ([...this.#objects.values()].filter(isOfThis).length < MAX_PERSISTENT) return;
    throw new MixionError("value_too_large", `${uid} has ${MAX_PERSISTENT} persistent objects already`);
  }

  /** Receives from all ports that must be saved, and from no others. */
  #refreshKeeper(entry: ObjectEntry): void {
    const { id, type, persist } = entry.descriptor;
    if (!persist) return this.#dropKeeper(entry);
    entry.keeper ??= new Keeper({}, () => this.#options.onValuesChange?.(id));
    const { feeds, values } = entry.keeper;
    const wanted = new Set(keptPorts(this.types.get(type)!));
    for (const [port, feed] of [...feeds]) {
      if (wanted.has(port)) continue;
      this.#detach(feed, entry.keeper);
      feeds.delete(port);
    }
    for (const port of Object.keys(values)) if (!wanted.has(port)) delete values[port];
    for (const port of wanted) if (!feeds.has(port)) feeds.set(port, this.#attach(id, port, entry.keeper));
  }

  #dropKeeper(entry: ObjectEntry): void {
    const { keeper } = entry;
    if (!keeper) return;
    entry.keeper = null;
    for (const feed of keeper.feeds.values()) this.#detach(feed, keeper);
    this.#options.onValuesChange?.(entry.descriptor.id);
  }

  /** Undefined if the object is not persistent, or is gone. */
  storedValues(object: string): StoredValues | undefined {
    return this.#objects.get(object)?.keeper?.values;
  }

  /** Asks the owner to make its objects again, after it has been away. */
  async #recreate(session: Session, type: TypeId): Promise<void> {
    const isLost = ({ descriptor, session: owner }: ObjectEntry) =>
      !owner && descriptor.persist && descriptor.created && descriptor.type === type;
    const entries = [...this.#objects.values()].filter(
      (entry) => isLost(entry) && entry.descriptor.id.startsWith(`${session.uid}/`),
    );
    await Promise.all(
      entries.map(async ({ descriptor, createdBy }) => {
        const { id, name, description, labels, parent, internal } = descriptor;
        try {
          await session.request({
            op: "create",
            type,
            key: id.slice(session.uid.length + 1),
            ins: {},
            by: createdBy ?? session.identity,
            name,
            ...(description && { description }),
            labels,
            ...(parent !== null && { parent }),
            ...(internal && { internal }),
            persist: true,
          });
        } catch (error) {
          this.warn(`${id} could not be made again: ${(error as Error).message}`);
        }
      }),
    );
  }

  async remove(session: Session, message: PlainObject): Promise<void> {
    const id = text(message, "object");
    const actor = this.#actor(session, message);
    const { by, through } = actor;
    const entry = this.#object(id);
    if (entry.session && (entry.session !== session || through)) {
      if (!entry.descriptor.created) {
        throw new MixionError("denied", `${id} was not made from an offer, so only its owner can remove it`);
      }
      this.#requireActor(actor, "create", entry.descriptor);
      this.audit(by, "remove", id, undefined, through);
      await entry.session.request({ op: "remove", object: id });
      return;
    }
    if (!entry.session) {
      // Others may also remove an object that is offline, to clean up.
      const needed = entry.descriptor.created ? "create" : "use";
      if (through || !this.permissionsOf(by).admin) this.#requireActor(actor, needed, entry.descriptor);
      this.audit(by, "remove", id, undefined, through);
    }
    for (const link of this.#linksOf(id)) this.#removeLink(link);
    entry.session = null;
    this.#forget(entry);
  }

  #goOffline(entry: ObjectEntry): void {
    entry.session = null;
    entry.descriptor = { ...entry.descriptor, online: false, offlineSince: Date.now() };
    if (entry.keeper || this.#isInUse(entry.descriptor.id)) this.#storedChange();
    this.#announce(entry.descriptor);
    for (const feed of this.#feeds.values()) {
      if (feed.object === entry.descriptor.id) feed.goOffline();
    }
    this.streams.objectOffline(entry.descriptor.id);
    entry.removeTimer = setTimeout(() => {
      entry.removeTimer = null;
      this.#forgetIfUnused(entry);
    }, this.#options.removeAfterMs ?? 10_000);
  }

  /**
   * An offline object stays listed as long as it has links or recorded history, so that editors
   * can show it, and until somebody removes it if it is persistent.
   */
  #forgetIfUnused(entry: ObjectEntry): void {
    if (entry.session || entry.removeTimer !== null || entry.descriptor.persist) return;
    if (!this.#isInUse(entry.descriptor.id)) this.#forget(entry);
  }

  #isInUse(id: string): boolean {
    return this.#recordings.has(id) || this.#linksOf(id).length > 0;
  }

  #forget(entry: ObjectEntry): void {
    const { id } = entry.descriptor;
    clearTimeout(entry.removeTimer);
    this.#objects.delete(id);
    const wasSaved = entry.keeper || this.#recordings.has(id);
    this.#recordings.delete(id);
    if (this.#mandates.delete(id)) this.#mandateChanged(this.#linksWith(id));
    this.gate?.forget?.(id);
    this.#dropKeeper(entry);
    if (wasSaved) this.#storedChange();
    for (const feed of this.#feeds.values()) {
      if (feed.object === id) feed.goOffline();
    }
    this.streams.objectOffline(id);
    for (const discovery of this.#discoveries) discovery.remove(entry.descriptor);
  }

  #object(id: string): ObjectEntry {
    const entry = this.#objects.get(id);
    if (!entry) throw new MixionError("not_found", `There is no object ${id}`);
    return entry;
  }

  #owner(id: string): Session {
    const { session } = this.#object(id);
    if (!session) throw new MixionError("offline", `${id} is offline`);
    return session;
  }

  #announce(descriptor: Descriptor): void {
    for (const discovery of this.#discoveries) discovery.update(descriptor);
  }

  /** The ports that a type has, but that the program of this session does not know. */
  #missing(type: ResolvedType, session: Session): string[] {
    const known = new Set<string>();
    for (const id of type.lineage) {
      const def = session.definitions.get(id) ?? this.types.definition(id)!;
      for (const kind of PORT_KINDS) {
        for (const name of Object.keys(def[kind])) known.add(`${kind}.${name}`);
      }
    }
    return PORT_KINDS.flatMap((kind) => Object.keys(type[kind]).map((name) => `${kind}.${name}`)).filter(
      (port) => !known.has(port),
    );
  }

  #refreshDescriptor(entry: ObjectEntry): void {
    if (!entry.session) return;
    const type = this.types.get(entry.descriptor.type)!;
    const missing = this.#missing(type, entry.session);
    if (isEqual(missing, entry.descriptor.missing)) return;
    entry.descriptor = { ...entry.descriptor, missing };
    this.#announce(entry.descriptor);
  }

  // --- Discovery ---

  discover(session: Session, query: DiscoverQuery, send: SendFound): () => void {
    const mayRead = (object: Descriptor) => this.#may(session.identity, "read", object);
    const discovery = new Discovery(query, this.types, send, mayRead);
    this.#discoveries.add(discovery);
    for (const { descriptor } of this.#objects.values()) discovery.update(descriptor);
    return () => this.#discoveries.delete(discovery);
  }

  watch(session: Session, topic: WatchTopic, send: SendFound): () => void {
    const watcher = new Watcher(topic, send, ({ offer, link }) => {
      const by = session.identity;
      if (offer) {
        const { lineage } = this.types.get(offer.type)!;
        return this.#may(by, "create", { id: offer.id, lineage });
      }
      return !link || [link.from, link.to].every((ref) => this.#mayRead(by, splitPortRef(ref).object));
    });
    this.#watchers.add(watcher);
    this.#fill(watcher);
    return () => this.#watchers.delete(watcher);
  }

  /** Tells a watcher about everything it may see, and that the rest is gone. */
  #fill(watcher: Watcher): void {
    if (watcher.topic === "types") for (const type of this.types.list()) watcher.update(type.id, { type });
    if (watcher.topic === "offers") for (const [id, { offer }] of this.#offers) watcher.update(id, { offer });
    if (watcher.topic === "links") {
      for (const [id, { info }] of this.#links) watcher.update(id, { link: info });
    }
  }

  /** `found` is null if it is gone. */
  #notify(topic: WatchTopic, id: string, found: Found | null): void {
    for (const watcher of this.#watchers) {
      if (watcher.topic === topic) watcher.update(id, found);
    }
  }

  // --- Offers ---

  /** Resolves when the persistent objects that were made from this offer are back. */
  async offer(session: Session, message: PlainObject): Promise<Offer> {
    const type = text(message, "type");
    const resolved = this.types.get(type);
    if (!resolved) throw new MixionError("type_unknown", `The type ${type} is not registered`);
    this.#requireShare(session, resolved);
    const id = `${session.uid}/${type}`;
    if (this.#offers.has(id)) throw new MixionError("object_exists", `${id} is already offered`);
    const offer = {
      id,
      type,
      label: optional(message, "label", text) ?? type,
      category: optional(message, "category", text) ?? "",
    };
    this.#offers.set(id, { offer, session });
    this.#notify("offers", id, { offer });
    await this.#recreate(session, type);
    return offer;
  }

  removeOffer(session: Session, type: string): void {
    const id = `${session.uid}/${type}`;
    const found = this.#offers.get(id);
    if (found?.session !== session) throw new MixionError("not_found", `There is no offer ${id}`);
    this.#offers.delete(id);
    this.#notify("offers", id, null);
  }

  async create(session: Session, message: PlainObject): Promise<Descriptor> {
    const typeId = text(message, "type");
    const found = [...this.#offers.values()].find(({ offer }) => offer.type === typeId);
    if (!found) throw new MixionError("not_found", `Nobody offers to create ${typeId}`);

    const type = this.types.get(typeId)!;
    const actor = this.#actor(session, message);
    const { by, through } = actor;
    this.#requireActor(actor, "create", { id: found.offer.id, lineage: type.lineage });
    const ins = message.ins === undefined ? {} : message.ins;
    if (!isPlainObject(ins)) invalid("ins", "must be an object");
    for (const [name, value] of Object.entries(ins)) {
      const port = own(type.ins, name);
      if (!port) throw new MixionError("not_found", `${typeId} has no ins.${name}`);
      refuse(checkValue(port, value), `ins.${name}`);
    }
    const key = optional(message, "key", text) ?? `new-${randomId()}`;
    if (!KEY.test(key)) invalid("key", "must not contain spaces or #");
    const object = `${found.session.uid}/${key}`;
    const existing = this.#objects.get(object);
    if (existing?.session) throw new MixionError("object_exists", `${object} is already shared`);
    if (existing?.keeper) throw new MixionError("object_exists", `${object} is saved, but offline`);

    this.audit(by, "create", object, typeId, through);
    await found.session.request({
      op: "create",
      type: typeId,
      key,
      ins: ins as Record<string, Json>,
      by,
      ...(through && { through }),
      name: optional(message, "name", text) ?? found.offer.label,
      ...descriptionIn(message),
      labels: optional(message, "labels", labels) ?? {},
      ...(message.parent !== undefined && { parent: text(message, "parent") }),
      ...(message.internal === true && { internal: true }),
      ...(message.persist === true && { persist: true }),
    });
    const entry = this.#object(object);
    if (entry.keeper) {
      entry.createdBy = by;
      this.#storedChange();
    }
    return entry.descriptor;
  }

  // --- Values, events and calls ---

  openStream(session: Session, sub: number, message: PlainObject): () => void {
    const object = text(message, "object");
    const port = text(message, "port");
    const maxLatencyMs = message.maxLatencyMs;
    if (maxLatencyMs !== undefined && !(Number.isFinite(maxLatencyMs) && (maxLatencyMs as number) > 0)) {
      invalid("maxLatencyMs", "must be larger than 0");
    }
    const descriptor = this.#objects.get(object)?.descriptor;
    // Like with `subscribe`, the object may come later.
    if (descriptor) {
      this.#require(session.identity, "read", descriptor);
      const type = this.types.get(descriptor.type)!;
      this.#requirePort(type, port, ["ins", "outs"], "any");
      if (!isStreamPort(type, port)) invalid("port", `${port} is a value. Subscribe to it instead`);
    }
    return this.streams.open(session, sub, `${object}#${port}`, maxLatencyMs as number | undefined);
  }

  subscribe(session: Session, sub: number, message: PlainObject): () => void {
    const object = text(message, "object");
    const ports = message.ports;
    if (!Array.isArray(ports) || !ports.every((port) => typeof port === "string")) {
      invalid("ports", "must be a list of ports");
    }
    const given = message.maxHz;
    if (given !== undefined && !(Number.isFinite(given) && (given as number) > 0)) {
      invalid("maxHz", "must be larger than 0");
    }
    const descriptor = this.#objects.get(object)?.descriptor;
    const type = this.types.get(descriptor?.type ?? "");
    if (descriptor) this.#require(session.identity, "read", descriptor);
    for (const port of new Set(ports)) {
      // An object that does not exist may come later, for example after the hub has restarted.
      if (type) this.#requirePort(type, port, ["ins", "outs", "events"]);
    }

    const maxHz = Math.min((given as number | undefined) ?? Infinity, this.#options.maxHz ?? Infinity);
    const subscribers = [...new Set(ports as string[])].map((port) => {
      const subscriber = new Subscriber(sub, session, 1000 / maxHz);
      const subscription: PortSubscription = { session, object, port, subscriber, feed: null };
      this.#subscriptions.add(subscription);
      if (this.#mayRead(session.identity, object)) this.#refreshSubscription(subscription);
      else subscriber.withdraw(port);
      return subscription;
    });
    return () => {
      for (const subscription of subscribers) {
        this.#subscriptions.delete(subscription);
        subscription.subscriber.stop();
        if (subscription.feed) this.#detach(subscription.feed, subscription.subscriber);
      }
    };
  }

  #refreshSubscription(subscription: PortSubscription): void {
    const { session, object, port, subscriber, feed } = subscription;
    const mayRead = this.#mayRead(session.identity, object);
    if (mayRead && !feed) {
      subscription.feed = this.#attach(object, port, subscriber);
    } else if (!mayRead && feed) {
      this.#detach(feed, subscriber);
      subscription.feed = null;
      subscriber.withdraw(port);
    }
  }

  async set(session: Session, message: PlainObject): Promise<void> {
    const object = text(message, "object");
    const port = text(message, "port");
    const { descriptor } = this.#object(object);
    const type = this.types.get(descriptor.type)!;
    const actor = this.#actor(session, message);
    const { by, through } = actor;
    this.#requireActor(actor, actionFor(type, port), descriptor);
    this.#requirePort(type, port, ["ins"]);
    const owner = this.#owner(object);

    const links = this.#linksTo(`${object}#${port}`);
    if (links.some((link) => link.stored.exclusive)) {
      throw new MixionError("port_linked", `${port} is controlled by an exclusive link`);
    }
    const hasValue = "value" in message;
    if (!hasValue && !("patch" in message)) invalid("value", "is missing");
    // The owner checks a patch, since only the owner is sure to know the value it applies to.
    if (hasValue) refuse(checkValue(this.#typeOf(`${object}#${port}`)!, message.value), port);

    this.audit(by, "set", `${object}#${port}`, undefined, through);
    await this.#override(`${object}#${port}`, () =>
      owner.request({
        op: "set",
        object,
        port,
        ...(hasValue ? { value: message.value as Json } : { patch: message.patch as Json }),
        by,
        ...(through && { through }),
      }),
    );
  }

  /** Something other than the link that an input follows sets it. The link shows that. */
  async #override(to: string, set: () => Promise<unknown>): Promise<void> {
    const overridden = this.#linksTo(to).filter(
      (link) => !link.isMulti && !link.isEvent && !link.info.overridden,
    );
    for (const link of overridden) link.setOverridden(true);
    try {
      await set();
    } catch (error) {
      for (const link of overridden) link.setOverridden(false);
      throw error;
    }
  }

  async call(session: Session, message: PlainObject): Promise<Json> {
    const object = text(message, "object");
    const name = text(message, "call");
    const { descriptor } = this.#object(object);
    const type = this.types.get(descriptor.type)!;
    const actor = this.#actor(session, message);
    this.#requireActor(actor, actionFor(type, `calls.${name}`), descriptor);
    const call = own(type.calls, name);
    if (!call) throw new MixionError("not_found", `${type.id} has no calls.${name}`);
    const owner = this.#owner(object);

    const given = message.args ?? {};
    if (!isPlainObject(given)) invalid("args", "must be an object");
    refuse(checkValue({ type: "struct", fields: call.args }, given), "args");
    const args = { ...defaultsOf(call.args), ...given } as Record<string, Json>;

    this.audit(actor.by, "call", `${object}#calls.${name}`, undefined, actor.through);
    const result = await this.#callOwner(owner, { object, call: name, args, ...actor });
    return resultFrom(result, call.result);
  }

  /** Makes the call that a call output is linked to. Whoever made the link is behind the call (DESIGN 9). */
  async callLinked(session: Session, message: PlainObject): Promise<Json> {
    const object = text(message, "object");
    const name = text(message, "caller");
    const { descriptor, session: owner } = this.#object(object);
    if (owner !== session) throw new MixionError("denied", `Only the owner of ${object} can use its call outputs`);
    const caller = own(this.types.get(descriptor.type)!.callers, name);
    if (!caller) throw new MixionError("not_found", `${descriptor.type} has no callers.${name}`);
    const ref = `${object}#callers.${name}`;
    const given = message.args ?? {};
    if (!isPlainObject(given)) invalid("args", "must be an object");
    refuse(checkValue(this.#typeOf(ref)!, given), "args");
    const link = [...this.#links.values()].find(({ from }) => from === ref);
    if (!link) throw new MixionError("not_linked", `${ref} is not linked to a call`);
    if (!link.isActive) throw new MixionError(link.info.problem?.code ?? "link_mismatch", link.info.problem?.message ?? "The link does not fit");

    const args = { ...defaultsOf(caller.args), ...given } as Json;
    const make = async () => {
      const call = link.callWith(args);
      const result = await this.#callOwner(this.#owner(call.object), call);
      const type = this.types.get(this.#object(call.object).descriptor.type)!;
      const value = resultFrom(result, own(type.calls, call.call)?.result ?? {});
      // Only what the call output has. The rest is of no use to its owner.
      const fields = this.#linkTypes.resultOf(this.#portRef(ref)!) ?? {};
      const wanted = Object.fromEntries(Object.entries(value).filter(([key]) => Object.hasOwn(fields, key)));
      return resultFrom({ value: wanted }, fields);
    };
    return link.watchCall(make());
  }

  async history(session: Session, message: PlainObject): Promise<PlainObject> {
    const object = text(message, "object");
    const port = text(message, "port");
    const { descriptor } = this.#object(object);
    this.#require(session.identity, "read", descriptor);
    const type = this.types.get(descriptor.type)!;
    this.#requirePort(type, port, ["ins", "outs", "events"], "any");
    const recorder = this.#recorderOf(descriptor, port);
    if (recorder) {
      try {
        return await this.#readHistory(recorder, object, port, message);
      } catch (error) {
        if (!(error instanceof MixionError) || error.code !== "no_history") throw error;
      }
    }
    if (!recorder && !descriptor.online && descriptor.recorded.includes(port)) {
      const [by] = [...this.#recordings.get(object)!].find(([, { ports }]) => ports.includes(port))!;
      throw new MixionError("offline", `${by} has the history of ${object}, but is offline`);
    }
    return this.#readHistory(this.#owner(object), object, port, message);
  }

  async #readHistory(from: Session, object: string, port: string, query: PlainObject): Promise<PlainObject> {
    const { last, from: start, to, cursor } = query;
    const { entries, next } = await from.request({
      op: "history",
      object,
      port,
      ...(typeof last === "number" && { last }),
      ...(typeof start === "number" && { from: start }),
      ...(typeof to === "number" && { to }),
      ...(typeof cursor === "string" && { cursor }),
    });
    return { entries: entries ?? [], next: next ?? "" };
  }

  /** The client has the history of these ports, and answers for it from now on (DESIGN 6.4). */
  provideHistory(session: Session, message: PlainObject): void {
    const id = text(message, "object");
    const ports = [...new Set(texts(message, "ports"))].sort();
    if (!this.permissionsOf(session.identity).record) {
      throw new MixionError("denied", `${session.uid} may not record the history of others`);
    }
    const entry = this.#object(id);
    this.#require(session.identity, "read", entry.descriptor);
    const type = this.types.get(entry.descriptor.type)!;
    const recordings = this.#recordings.get(id) ?? new Map<string, Recording>();
    const before = recordings.get(session.uid)?.ports ?? [];
    // A port that has gone from the type may still have history.
    for (const port of ports) if (!before.includes(port)) this.#requirePort(type, port, ["ins", "outs", "events"], "any");
    if (ports.length > 0) recordings.set(session.uid, { ports, session });
    else recordings.delete(session.uid);
    if (recordings.size > 0) this.#recordings.set(id, recordings);
    else this.#recordings.delete(id);
    if (isEqual(before, ports)) return;
    entry.descriptor = { ...entry.descriptor, recorded: this.#recordedPorts(id) };
    this.#announce(entry.descriptor);
    this.#storedChange();
    this.#forgetIfUnused(entry);
  }

  #recordedPorts(id: string): string[] {
    return [...new Set([...(this.#recordings.get(id)?.values() ?? [])].flatMap(({ ports }) => ports))].sort();
  }

  /** It must still have the permissions. If there are several, the first one answers. */
  #recorderOf(object: Descriptor, port: string): Session | undefined {
    for (const { ports, session } of this.#recordings.get(object.id)?.values() ?? []) {
      if (!session || !ports.includes(port)) continue;
      if (this.permissionsOf(session.identity).record && this.#may(session.identity, "read", object)) return session;
    }
    return undefined;
  }

  /** Something about a port that the hub subscribes to, from its owner. */
  receive(session: Session, message: PlainObject): void {
    const feed = session.upstreams.get(message.sub as number);
    if (!feed) return; // It was stopped while the message was on its way.
    const seq = number(message, "seq", message.op === "stale");
    const time = number(message, "time", message.op === "stale" || message.op === "subscribed");
    const isStale = message.stale === true;
    const type = this.#typeOf(`${feed.object}#${feed.port}`)!;

    switch (message.op) {
      case "subscribed":
        return feed.start(text(message, "run"), seq);
      case "stale":
        return feed.setStale(isStale);
      case "value":
        refuse(checkValue(type, message.value), feed.port);
        return feed.setValue(message.value as Json, seq, time, isStale);
      case "patch": {
        if (!feed.hasValue) return;
        const patch = message.patch as Json;
        const problem = checkPatched(type, feed.value, applyPatch(feed.value, patch), patch);
        if (problem) this.#restartFeed(feed); // Later changes would no longer fit.
        refuse(problem, feed.port);
        return feed.patchValue(patch, seq, time, isStale);
      }
      case "event":
        refuse(checkValue(type, message.data), feed.port);
        return feed.emit(message.data as Json, seq, time);
    }
  }

  #attach(object: string, port: string, receiver: Receiver): Feed {
    const key = `${object}#${port}`;
    let feed = this.#feeds.get(key);
    if (!feed) {
      feed = new Feed(object, port);
      this.#feeds.set(key, feed);
    }
    this.#startFeed(feed);
    feed.add(receiver);
    return feed;
  }

  #detach(feed: Feed, receiver: Receiver): void {
    feed.receivers.delete(receiver);
    if (feed.receivers.size > 0) return;
    this.#feeds.delete(`${feed.object}#${feed.port}`);
    const owner = this.#objects.get(feed.object)?.session;
    if (owner && feed.upstream !== null) {
      owner.upstreams.delete(feed.upstream);
      owner.send({ op: "stop", sub: feed.upstream });
    }
  }

  #startFeed(feed: Feed): void {
    const entry = this.#objects.get(feed.object);
    if (!entry?.session || feed.upstream !== null) return;
    if (!hasPort(this.types.get(entry.descriptor.type)!, feed.port)) return;
    feed.upstream = entry.session.nextId();
    entry.session.upstreams.set(feed.upstream, feed);
    entry.session.send({ op: "subscribe", id: feed.upstream, object: feed.object, ports: [feed.port] });
  }

  /** Its port has gone. Those that receive from it keep the last value, which is now stale. */
  #stopFeed(feed: Feed, owner: Session): void {
    if (feed.upstream === null) return;
    owner.upstreams.delete(feed.upstream);
    owner.send({ op: "stop", sub: feed.upstream });
    feed.goOffline();
  }

  /** Asks the owner for the whole value again. */
  #restartFeed(feed: Feed): void {
    const owner = this.#objects.get(feed.object)?.session;
    if (!owner || feed.upstream === null) return;
    owner.upstreams.delete(feed.upstream);
    owner.send({ op: "stop", sub: feed.upstream });
    feed.upstream = null;
    this.#startFeed(feed);
  }

  #requirePort(type: ResolvedType, port: string, kinds: string[], content: "values" | "any" = "values"): void {
    if (!kinds.includes(port.split(".", 1)[0]!) || !hasPort(type, port)) {
      throw new MixionError("not_found", `${type.id} has no ${port} that can be used here`);
    }
    if (content === "values" && isStreamPort(type, port)) {
      throw new MixionError("invalid_value", `${port} is a stream, which has no value. Open it instead`);
    }
  }

  /** The type of a port, with type variables replaced. Events and calls give a struct. */
  #typeOf(ref: string): PortType | undefined {
    const found = this.#portRef(ref);
    return found && this.#linkTypes.typeOf(found);
  }

  #portRef(ref: string): PortRef | undefined {
    const { object, port } = splitPortRef(ref);
    const entry = this.#objects.get(object);
    return entry && { object, port, type: this.types.get(entry.descriptor.type)! };
  }

  // --- Links ---

  link(session: Session, message: PlainObject): Link {
    const actor = this.#actor(session, message);
    const { by: createdBy, through, mandate } = actor;
    const from = text(message, "from");
    const to = text(message, "to");
    for (const ref of [from, to]) {
      const { object, port } = splitPortRef(ref);
      const { descriptor } = this.#object(object);
      const type = this.types.get(descriptor.type)!;
      this.#requireActor(actor, ref === from ? "read" : actionFor(type, port), descriptor);
      this.#requirePort(type, port, [...PORT_KINDS], "any");
    }
    const existing = this.#linksTo(to);
    if (existing.some((link) => link.from === from)) {
      throw new MixionError("port_linked", `${from} is already linked to ${to}`);
    }
    if (from.includes("#callers.") && [...this.#links.values()].some((link) => link.from === from)) {
      throw new MixionError("port_linked", `${from} already has a link, and two calls would give two results`);
    }
    const isEvent = from.includes("#events.");
    const isIn = to.includes("#ins.");
    if (isIn && !isEvent && existing.some((link) => !link.isEvent) && !this.#isMulti(to)) {
      throw new MixionError("port_linked", `${to} already has a link`);
    }
    const isExclusive = message.exclusive === true || existing.some(({ stored }) => stored.exclusive);
    if (isIn && existing.length > 0 && isExclusive) {
      throw new MixionError("port_linked", `An exclusive link to ${to} must be the only one`);
    }

    const id = `link-${randomId()}`;
    const problem = this.#linkTypes.link(id, this.#portRef(from)!, this.#portRef(to)!);
    if (problem) {
      throw new MixionError("link_mismatch", `${from} cannot be linked to ${to}`, [problem]);
    }
    const stored: StoredLink = {
      id,
      from,
      to,
      exclusive: message.exclusive === true,
      createdBy,
      ...(through && { through }),
      ...(mandate && { mandate }),
    };
    const link = new Link(stored, this.#isMulti(to), this.#linkContext);
    this.#links.set(id, link);
    this.audit(createdBy, "link", to, `from ${from}`, through);
    this.#notify("links", id, { link: link.info });
    this.#activate(link);
    this.#storedChange();
    return link;
  }

  unlink(session: Session, id: string): void {
    const link = this.#links.get(id);
    if (!link) throw new MixionError("not_found", `There is no link ${id}`);
    const { object, port } = link.target;
    const { lineage, type } = this.#objects.get(object)?.descriptor ?? { lineage: [], type: "" };
    // A client can always take back what it has made for somebody.
    const isTheirs = link.stored.through?.client === session.identity.client;
    if (!isTheirs) this.#require(session.identity, actionFor(this.types.get(type), port), { id: object, lineage });
    this.audit(session.identity, "unlink", link.to, `from ${link.from}`);
    this.#removeLink(link);
  }

  #removeLink(link: Link): void {
    const { id } = link.stored;
    this.#links.delete(id);
    this.#linkTypes.unlink(id);
    this.#deactivate(link);
    this.#refreshStream(link);
    const { object, port } = link.target;
    const to = this.#portRef(link.to);
    if (port.startsWith("ins.") && !link.isEvent && !(to && isStreamPort(to.type, port))) {
      this.#objects
        .get(object)
        ?.session?.send({ op: "in.unlinked", object, port, source: link.from });
    }
    this.#notify("links", id, null);
    for (const ref of [link.from, link.to]) {
      const entry = this.#objects.get(splitPortRef(ref).object);
      if (entry) this.#forgetIfUnused(entry);
    }
    this.#storedChange();
  }

  #activate(link: Link): void {
    const { object, port } = splitPortRef(link.from);
    const from = this.#portRef(link.from);
    link.isActive = true;
    if (link.isCaller) return;
    // A stream runs only while the one that has the input receives it.
    if (from && isStreamPort(from.type, port)) this.#refreshStream(link);
    else link.feed = this.#attach(object, port, link);
  }

  #deactivate(link: Link): void {
    link.isActive = false;
    if (link.feed) this.#detach(link.feed, link);
    link.feed = null;
  }

  #refreshStream(link: Link): void {
    this.streams.refresh(({ ref }) => ref === link.to);
  }

  /** For when the type of an object, or the permissions of those who made links, have changed. */
  #recheckLinks(links: Link[]): void {
    for (const link of links) this.#linkTypes.unlink(link.stored.id);
    for (const link of links) {
      const problem = this.#tryLink(link);
      if (problem) {
        this.#deactivate(link);
        link.setProblem(problem.code, problem.message);
        this.#refreshStream(link);
      } else if (!link.feed && !(link.isCaller && link.isActive)) {
        link.setProblem(null);
        this.#activate(link);
      }
    }
  }

  #tryLink(link: Link): { code: ErrorCode; message: string } | null {
    const from = this.#portRef(link.from);
    const to = this.#portRef(link.to);
    if (!from || !to) return { code: "link_mismatch", message: "an object is missing" };
    const { mandate } = link.stored;
    if (mandate && !this.#mandates.has(mandate)) {
      return { code: "denied", message: `${mandate} has no permissions now` };
    }
    const actor = { ...link.behind, ...(mandate && { mandate }) };
    const isRefused =
      this.#refusal(actor, "read", { id: from.object, lineage: from.type.lineage }) ??
      this.#refusal(actor, actionFor(to.type, to.port), { id: to.object, lineage: to.type.lineage });
    if (isRefused) {
      return { code: "denied", message: `${nameOf(actor.by)}, who made it, no longer has permission` };
    }
    const problem = this.#linkTypes.link(link.stored.id, from, to);
    return problem && { code: "link_mismatch", message: problem.message };
  }

  #linksTo(ref: string): Link[] {
    return [...this.#links.values()].filter((link) => link.to === ref);
  }

  #linksOf(object: string): Link[] {
    return [...this.#links.values()].filter(
      (link) => link.from.startsWith(`${object}#`) || link.to.startsWith(`${object}#`),
    );
  }

  #isMulti(ref: string): boolean {
    const found = this.#portRef(ref);
    const port = found?.port.startsWith("ins.") && own(found.type.ins, found.port.slice(4));
    return port ? port.multi === true : false;
  }

  // --- Storage ---

  snapshot(): StoredState {
    const links = [...this.#links.values()].map((link) => link.stored);
    const ids = new Set(links.flatMap(({ from, to }) => [from, to].map((ref) => splitPortRef(ref).object)));
    for (const [id, { keeper }] of this.#objects) if (keeper || this.#recordings.has(id)) ids.add(id);
    const entries = [...ids].flatMap((id) => this.#objects.get(id) ?? []);
    const objects = entries.map(({ descriptor, createdBy }) => ({ ...descriptor, ...(createdBy && { createdBy }) }));
    // The standard types come with the hub, and may have changed when it starts again.
    const types = new Set(objects.flatMap((object) => object.lineage).filter((id) => !this.types.isStandard(id)));
    return {
      types: this.types.list().flatMap(({ id }) => (types.has(id) ? this.types.definition(id)! : [])),
      objects: objects.map((object) => ({ ...object, online: false })),
      links,
      recorded: [...this.#recordings].flatMap(([object, recordings]) =>
        [...recordings].map(([by, { ports }]) => ({ object, by, ports })),
      ),
      mandates: this.mandates(),
    };
  }

  #storedChange(): void {
    this.#options.onStoredChange?.();
  }

  #restore({ types, objects, links, recorded = [], mandates = [], values = {} }: StoredState): void {
    for (const def of types) {
      // Older files have them.
      if (this.types.isStandard(`${def.name}@${def.version}`)) continue;
      try {
        this.types.define(def);
      } catch (error) {
        this.warn(`A stored type is not used: ${(error as Error).message}`);
      }
    }
    for (const { createdBy, ...given } of objects) {
      if (!this.types.get(given.type)) continue;
      // Older files lack some of this. If the hub ended first, nobody knows when the owner did.
      const { persist = false, recorded = [], offlineSince } = given;
      const descriptor = { ...given, persist, recorded, offlineSince: offlineSince ?? Date.now() };
      const { id } = descriptor;
      const entry: ObjectEntry = { descriptor, session: null, removeTimer: null, ...(createdBy && { createdBy }) };
      this.#objects.set(id, entry);
      if (!descriptor.persist) continue;
      entry.keeper = new Keeper(values[id] ?? {}, () => this.#options.onValuesChange?.(id));
      this.#refreshKeeper(entry);
    }
    for (const { object, by, ports } of recorded) {
      if (!this.#objects.has(object)) continue;
      const recordings = this.#recordings.get(object) ?? new Map<string, Recording>();
      this.#recordings.set(object, recordings.set(by, { ports, session: null }));
    }
    for (const mandate of mandates) this.#mandates.set(mandate.object, mandate);
    for (const stored of links) {
      const link = new Link(stored, this.#isMulti(stored.to), this.#linkContext);
      const problem = this.#tryLink(link);
      if (problem) link.setProblem(problem.code, problem.message);
      this.#links.set(stored.id, link);
      if (!problem) this.#activate(link);
    }
  }
}

/** One client's list of types, offers or links, and what it has been told so far. */
class Watcher {
  readonly #known = new Map<string, Found>();

  constructor(
    readonly topic: WatchTopic,
    readonly send: SendFound,
    readonly isVisible: (found: Found) => boolean,
  ) {}

  update(id: string, found: Found | null): void {
    const known = this.#known.get(id);
    if (found && this.isVisible(found)) {
      if (known && isEqual(known, found)) return;
      this.#known.set(id, found);
      this.send(known ? "changed" : "added", found);
    } else if (known) {
      this.#known.delete(id);
      this.send("removed", known);
    }
  }
}

/** One discovery by one client, and what it has been told so far. */
class Discovery {
  readonly #known = new Map<string, Descriptor>();

  constructor(
    readonly query: DiscoverQuery,
    readonly types: TypeRegistry,
    readonly send: SendFound,
    readonly mayRead: (object: Descriptor) => boolean,
  ) {}

  update(object: Descriptor): void {
    if (!this.#matches(object) || !this.mayRead(object)) return this.remove(object);
    const known = this.#known.get(object.id);
    if (known && isEqual(known, object)) return;
    this.#known.set(object.id, object);
    this.send(known ? "changed" : "added", { object });
  }

  remove(object: Descriptor): void {
    if (this.#known.delete(object.id)) this.send("removed", { object });
  }

  #matches(object: Descriptor): boolean {
    const { type, where = {}, tags = [], parent, object: id, internal } = this.query;
    if (object.internal && !internal) return false;
    if (id !== undefined && object.id !== id) return false;
    if (parent !== undefined && object.parent !== parent) return false;
    if (!Object.entries(where).every(([key, value]) => own(object.labels, key) === value)) return false;
    const objectTags = this.types.get(object.type)?.tags ?? [];
    if (!tags.every((tag) => objectTags.includes(tag))) return false;
    // "Lamp" without a version matches every version.
    const isMatch = (id: string) => id === type || id.slice(0, id.lastIndexOf("@")) === type;
    return type === "*" || object.lineage.some(isMatch);
  }
}

/** The broker's side of one connection. */
export class Session implements Outlet, Target {
  /** What the client says that it is, until it has been admitted. */
  uid = "";
  name = "";
  instance = "";
  #identity: Identity | null = null;
  readonly since = Date.now();
  /** The definitions that this client has sent, which tell what its objects can do. */
  readonly definitions = new Map<TypeId, Definition>();
  /** The broker's subscriptions at this client. */
  readonly upstreams = new Map<number, Feed>();
  streams: StreamOutlet | null = null;

  #lastId = 0;
  #isClosed = false;
  readonly #subscriptions = new Map<number, () => void>();
  readonly #waiting = new Set<Subscriber>();
  readonly #requests = new Map<
    number,
    { resolve(result: PlainObject): void; reject(error: Error): void; timer: unknown }
  >();

  constructor(
    readonly broker: Broker,
    readonly connection: Connection,
  ) {}

  get isAdmitted(): boolean {
    return this.#identity !== null;
  }

  get identity(): Identity {
    return this.#identity ?? { client: this.uid };
  }

  /** Lets the client in. A new key is sent to it first. */
  admit(identity: Identity, key?: string): void {
    if (this.#isClosed || this.#identity) return;
    this.#identity = identity;
    this.broker.addSession(this);
    if (key) this.send({ op: "key", key });
    const permissions = this.broker.permissionsOf(identity);
    this.send({ op: "hello", protocol: PROTOCOL_VERSION, uid: this.uid, time: Date.now(), permissions });
  }

  /** `canSetUp` tells that the client may become the administrator with the setup code. */
  wait(code: string, canSetUp: boolean): void {
    this.send({ op: "waiting", code, canSetUp });
  }

  nextId(): number {
    return ++this.#lastId;
  }

  send(message: HubMessage): void {
    if (!this.#isClosed) this.connection.send(message);
  }

  request(message: Unnumbered<HubMessage>, timeoutMs = this.broker.requestTimeoutMs): Promise<PlainObject> {
    return new Promise((resolve, reject) => {
      if (this.#isClosed) return reject(new MixionError("offline", `${this.uid} is offline`));
      const id = this.nextId();
      const timer = setTimeout(() => {
        this.#requests.delete(id);
        reject(new MixionError("timeout", `${this.uid} did not answer in time`));
      }, timeoutMs);
      this.#requests.set(id, { resolve, reject, timer });
      this.send({ ...message, id } as HubMessage);
    });
  }

  isCongested(): boolean {
    return this.connection.isCongested?.() ?? false;
  }

  whenReady(subscriber: Subscriber): void {
    this.#waiting.add(subscriber);
  }

  /** The client has opened its connection for streams. Returns a function for when it is closed. */
  attachStreams(sink: StreamSink): () => void {
    const outlet = new StreamOutlet(sink);
    // A new one replaces one that was lost, which nobody may have noticed yet.
    if (this.streams) this.#setStreams(null);
    this.#setStreams(outlet);
    return () => {
      if (this.streams === outlet) this.#setStreams(null);
    };
  }

  #setStreams(outlet: StreamOutlet | null): void {
    this.streams = outlet;
    this.broker.streams.outletChanged(this);
  }

  /** What comes on the connection for streams: frames, and `opened` before the first of them. */
  receiveStream(data: Uint8Array | object): void {
    if (this.#isClosed) return;
    try {
      if (data instanceof Uint8Array) return this.broker.streams.frame(this, data);
      const message = data as PlainObject;
      if (message.op !== "opened") invalid("op", 'must be "opened" here');
      this.broker.streams.opened(this, message.sub, text(message, "run"), number(message, "seq", true));
    } catch (error) {
      if (!(error instanceof MixionError)) throw error;
      const { code, message, problems } = error;
      this.send({ op: "error", code, message, ...(problems.length > 0 && { problems }) });
    }
  }

  /** The transport has sent what was waiting. */
  drain(): void {
    for (const subscriber of [...this.#waiting]) {
      if (this.isCongested()) return;
      this.#waiting.delete(subscriber);
      subscriber.flush();
    }
  }

  close(): void {
    if (this.#isClosed) return;
    this.#isClosed = true;
    for (const stop of this.#subscriptions.values()) stop();
    this.#subscriptions.clear();
    this.#waiting.clear();
    this.streams = null;
    this.broker.removeSession(this);
    this.broker.gate?.leave(this);
    for (const { reject, timer } of this.#requests.values()) {
      clearTimeout(timer);
      reject(new MixionError("offline", `${this.uid} went offline before it answered`));
    }
    this.#requests.clear();
    this.connection.close?.("offline", "The session has ended");
  }

  receive(message: unknown): void {
    if (this.#isClosed) return;
    const given = isPlainObject(message) ? message : {};
    const id = Number.isSafeInteger(given.id) ? (given.id as number) : undefined;
    const fail = (error: unknown) => {
      const known = error instanceof MixionError ? error : null;
      if (!known) this.broker.warn(`A message from ${this.uid} failed: ${(error as Error).stack}`);
      this.send({
        op: "error",
        ...(id !== undefined && { id }),
        code: known?.code ?? "invalid_value",
        message: known?.message ?? "The message could not be handled",
        ...(known?.problems.length && { problems: known.problems }),
      });
    };
    const reply = (result: object | void) => {
      if (result && id !== undefined) this.send({ ...result, op: "result", id });
    };
    try {
      const result = this.#handle(given, id);
      if (result instanceof Promise) result.then(reply).catch(fail);
      else reply(result);
    } catch (error) {
      fail(error);
    }
  }

  /** Returns what to answer, or nothing for messages that are not requests. */
  #handle(message: PlainObject, id = 0): object | void | Promise<object | void> {
    const { broker } = this;
    const op = message.op as ClientMessage["op"];
    if (!this.uid && op !== "hello") invalid("op", 'must be "hello" in the first message');
    if (!this.isAdmitted && op !== "hello" && op !== "setup") {
      throw new MixionError("awaiting_approval", `${this.uid} has not been approved`);
    }

    switch (op) {
      case "hello":
        return this.#hello(message);
      case "setup":
        if (this.isAdmitted || !broker.gate) throw new MixionError("denied", "This client is approved already");
        broker.gate.setUp(this, text(message, "code"));
        return {};

      case "result":
      case "error": {
        const request = this.#requests.get(id);
        if (!request) {
          if (op === "error") broker.warn(`${this.uid} reports: ${message.message}`);
          return;
        }
        this.#requests.delete(id);
        clearTimeout(request.timer);
        if (op === "result") return request.resolve(message);
        return request.reject(
          new MixionError((message.code as ErrorCode) ?? "invalid_value", String(message.message)),
        );
      }

      case "subscribed":
      case "value":
      case "patch":
      case "stale":
      case "event":
        return broker.receive(this, message);

      case "type.define":
        return broker.define(this, message.def);
      case "describe":
        return { type: broker.describe(this, message) };
      case "share":
        return { object: broker.share(this, message) };
      case "rename":
        return { object: broker.rename(this, message) };
      case "retype":
        return { object: broker.retype(this, message) };
      case "remove":
        return broker.remove(this, message).then(() => ({}));
      case "stored":
        return { values: broker.storedValues(`${this.uid}/${text(message, "key")}`) ?? {} };
      case "offer":
        return broker.offer(this, message).then((offer) => ({ offer }));
      case "offer.remove":
        broker.removeOffer(this, text(message, "type"));
        return {};
      case "create":
        return broker.create(this, message).then((object) => ({ object }));

      case "discover": {
        const query: DiscoverQuery = {
          type: text(message, "type"),
          where: optional(message, "where", labels),
          tags: optional(message, "tags", texts),
          parent: optional(message, "parent", text),
          object: optional(message, "object", text),
          internal: message.internal === true,
        };
        return this.#subscribe(id, () =>
          broker.discover(this, query, (op, found) => this.send({ op, sub: id, ...found })),
        );
      }
      case "watch": {
        const topic = text(message, "topic") as WatchTopic;
        if (!["types", "offers", "links"].includes(topic)) invalid("topic", "is not known");
        return this.#subscribe(id, () =>
          broker.watch(this, topic, (op, found) => this.send({ op, sub: id, ...found })),
        );
      }
      case "subscribe":
        return this.#subscribe(id, () => broker.subscribe(this, id, message));
      case "open":
        return this.#subscribe(id, () => broker.openStream(this, id, message));
      case "stop": {
        const sub = message.sub as number;
        this.#subscriptions.get(sub)?.();
        this.#subscriptions.delete(sub);
        return;
      }

      case "set":
        return broker.set(this, message).then(() => ({}));
      case "call":
        return broker.call(this, message).then((value) => ({ value }));
      case "call.linked":
        return broker.callLinked(this, message).then((value) => ({ value }));
      case "pass.end":
        return broker.endPass(this, text(message, "pass"));
      case "mandate":
        broker.giveMandate(this, message);
        return {};
      case "may":
        return { objects: broker.may(this, message) };
      case "history":
        return broker.history(this, message);
      case "history.provide":
        broker.provideHistory(this, message);
        return {};
      case "link":
        return { link: broker.link(this, message).info };
      case "unlink":
        broker.unlink(this, text(message, "link"));
        return {};

      default:
        throw new MixionError("not_implemented", `The message "${op}" is not known`);
    }
  }

  #hello(message: PlainObject): void {
    if (this.uid) invalid("op", "must be sent only once");
    if (message.protocol !== PROTOCOL_VERSION) {
      const versions = `This program uses protocol ${message.protocol} of MiXion, and the hub uses protocol ${PROTOCOL_VERSION}`;
      throw new MixionError("not_implemented", `${versions}. Load the page again, or use a version of the program that fits the hub`);
    }
    const uid = text(message, "uid");
    if (!UID.test(uid)) invalid("uid", "must be letters, digits, and . _ : -");
    this.instance = optional(message, "instance", text) ?? randomId();
    this.name = optional(message, "name", text) ?? uid;
    const key = optional(message, "key", text);
    const wants = parsePermissions(message.wants ?? {});
    this.uid = uid;
    const { gate } = this.broker;
    if (!gate || this.connection.isTrusted) return this.admit({ client: uid });
    try {
      gate.enter(this, { key, wants });
    } catch (error) {
      if (!(error instanceof MixionError)) throw error;
      this.send({ op: "error", code: error.code, message: error.message });
      this.close();
    }
  }

  #subscribe(id: number, start: () => () => void): object {
    if (!id || this.#subscriptions.has(id)) invalid("id", "must be a new number");
    this.#subscriptions.set(id, start());
    return {};
  }
}

// --- Reading messages ---

function text(message: PlainObject, key: string): string {
  const value = message[key];
  return typeof value === "string" && value !== "" ? value : invalid(key, "must be a text");
}

/** The description of an object, if it has one. An empty one is none. */
function descriptionIn({ description }: PlainObject): { description?: string } {
  if (description === undefined || description === null || description === "") return {};
  return typeof description === "string" ? { description } : invalid("description", "must be a text");
}

function texts(message: PlainObject, key: string): string[] {
  const value = message[key];
  return Array.isArray(value) && value.every((item) => typeof item === "string")
    ? value
    : invalid(key, "must be a list of texts");
}

function labels(message: PlainObject, key: string): Labels {
  const value = message[key];
  return isPlainObject(value) && Object.values(value).every((item) => typeof item === "string")
    ? (value as Labels)
    : invalid(key, "must be an object with texts");
}

function number(message: PlainObject, key: string, isOptional: boolean): number {
  const value = message[key];
  if (value === undefined && isOptional) return 0;
  return Number.isFinite(value) ? (value as number) : invalid(key, "must be a number");
}

function optional<T>(
  message: PlainObject,
  key: string,
  read: (message: PlainObject, key: string) => T,
): T | undefined {
  return message[key] === undefined || message[key] === null ? undefined : read(message, key);
}

/** What somebody must be permitted to do, to use this input or call. */
/** What somebody needs to set this input, or to make this call. */
export function actionFor(type: Pick<ResolvedType, "ins" | "calls"> | undefined, port: string): Action {
  const name = port.slice(port.indexOf(".") + 1);
  const found = type && (port.startsWith("calls.") ? own(type.calls, name) : own(type.ins, name));
  return found?.edit ? "edit" : "use";
}

function hasPort(type: ResolvedType, port: string): boolean {
  const at = port.indexOf(".");
  const kind = PORT_KINDS.find((item) => item === port.slice(0, at));
  return kind !== undefined && Object.hasOwn(type[kind], port.slice(at + 1));
}

function isStreamPort(type: ResolvedType, port: string): boolean {
  const [kind, name] = [port.slice(0, port.indexOf(".")), port.slice(port.indexOf(".") + 1)];
  const found = (kind === "ins" || kind === "outs") && own(type[kind], name);
  return found ? isStream(found) : false;
}

function defaultsOf(fields: Record<string, Field>): Record<string, Json> {
  const defaults = Object.entries(fields).filter(([, field]) => field.default !== undefined);
  return Object.fromEntries(defaults.map(([name, field]) => [name, field.default!]));
}

/** What a call has returned. An older program can lack a value that was added later, which then has its default. */
function resultFrom(result: PlainObject, fields: Record<string, Field>): Record<string, Json> {
  const value = isPlainObject(result.value) ? (result.value as Record<string, Json>) : {};
  refuse(checkValue({ type: "struct", fields }, value), "result");
  return { ...defaultsOf(fields), ...value };
}

function invalid(path: string, message: string): never {
  throw new MixionError("invalid_value", "The message is not valid", [{ path, message }]);
}

function refuse(problem: Problem | null, at: string): void {
  if (!problem) return;
  const path = problem.path ? `${at}.${problem.path}` : at;
  throw new MixionError("invalid_value", "The value is not valid", [{ path, message: problem.message }]);
}

/** Not for secrets. */
export function randomId(): string {
  return Math.random().toString(36).slice(2, 10).padEnd(8, "0");
}
