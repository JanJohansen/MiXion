// The control messages between a client and the hub (DESIGN 13.2).
//
// Both sides send requests with an `id` of their own, and the other side answers with
// `result` or `error` and the same id. Messages with a `sub` belong to a subscription, and
// carry the id of the request that started it.

import type { ErrorCode, Problem } from "./errors";
import type { Action, Flag, Permissions, Wants } from "./permissions";
import type { Definition, Json, ResolvedType, TypeDef, TypeId } from "./types";

export const PROTOCOL_VERSION = 2;

/** Who is behind an action. Version 1 has only clients (DESIGN 12.4). */
export interface Identity {
  client: string;
  user?: string;
  /** The agent that does it for them, if it has permissions of its own (DESIGN 12.3). */
  agent?: string;
}

export type Labels = Record<string, string>;

/** What discovery tells about an object (DESIGN 7.1). */
export interface Descriptor {
  id: string;
  type: TypeId;
  lineage: TypeId[];
  name: string;
  /** What this object is for. Without one, the description of its type tells it. */
  description?: string;
  labels: Labels;
  parent: string | null;
  scope: "lan" | "public";
  online: boolean;
  /** When its owner went away, or null while it is online. */
  offlineSince: number | null;
  internal: boolean;
  /** True if it was made from an offer, and can therefore be removed by others. */
  created: boolean;
  /** The hub saves the object and its values (DESIGN 7.3). */
  persist: boolean;
  /** Ports whose history somebody keeps, such as the Recorder (DESIGN 6.4). */
  recorded: string[];
  /** Ports that the type has, but this object lacks because its program is older. */
  missing: string[];
}

export interface Offer {
  /** "uid/type", such as "flow/logic.Delay@1" */
  id: string;
  type: TypeId;
  label: string;
  category: string;
}

export interface LinkInfo {
  id: string;
  /** "object#port", such as "knob-1/main#outs.value" */
  from: string;
  to: string;
  exclusive: boolean;
  createdBy: Identity;
  /** The client that made it for them, and the object of that client whose mandate it used. */
  through?: Identity;
  mandate?: string;
  /** True if somebody has set the input by hand since the link last did. */
  overridden: boolean;
  problem: { code: ErrorCode; message: string } | null;
}

/** An entry in the history of a port (DESIGN 6.4). */
export interface Entry {
  run: string;
  seq: number;
  time: number;
  value: Json;
}

/** A period for which there is nothing. */
export interface Gap {
  gap: true;
  from: number;
  to: number;
}

export interface HistoryQuery {
  /** Only the latest entries in the period. */
  last?: number;
  /** The first millisecond of the period, and the first one after it. */
  from?: number;
  to?: number;
  /** From the page before. The rest of the query must be the same. */
  cursor?: string;
}

export interface HistoryPage {
  entries: (Entry | Gap)[];
  /** Where the next page starts. Empty on the last page. */
  next: string;
}

export interface DiscoverQuery {
  type: string;
  where?: Labels;
  tags?: string[];
  parent?: string;
  object?: string;
  /** Also find objects that are marked internal. */
  internal?: boolean;
}

export interface ShareOptions {
  key: string;
  name?: string;
  description?: string;
  labels?: Labels;
  parent?: string;
  scope?: "lan" | "public";
  internal?: boolean;
  /** The object was made from an offer. */
  created?: boolean;
  /** Save the object and its values. */
  persist?: boolean;
}

export type WatchTopic = "types" | "offers" | "links";

type Update = { value: Json } | { patch: Json };
/**
 * The pass that came with a call. This is then done for the one who made it (DESIGN 12.3). A harness
 * also tells which agent it is. Or an own object that somebody has given a mandate.
 */
export type OnBehalf = { pass?: string; agent?: string; mandate?: string };
type Moment = { seq: number; time: number };

/** Sent by both sides. */
type CommonMessage =
  | { op: "result"; id: number; [key: string]: unknown }
  | { op: "error"; id?: number; code: ErrorCode; message: string; problems?: Problem[] }
  // About a subscribed port. The owner sends these to the hub, and the hub to subscribers.
  | { op: "subscribed"; sub: number; port: string; run: string; seq: number }
  | ({ op: "value"; sub: number; port: string; value: Json; stale?: boolean } & Moment)
  | ({ op: "patch"; sub: number; port: string; patch: Json; stale?: boolean } & Moment)
  | { op: "stale"; sub: number; port: string; stale: boolean }
  | ({ op: "event"; sub: number; port: string; data: Json } & Moment)
  // Requests that the hub passes on to the owner.
  | { op: "subscribe"; id: number; object: string; ports: string[]; maxHz?: number }
  | { op: "stop"; sub: number }
  // Streams. These two come on the connection for streams, in the right order with the frames.
  | { op: "opened"; sub: number; port?: string; type?: string; channel?: number; run: string; seq: number }
  | { op: "closed"; sub: number; port: string; code: ErrorCode }
  | ({ op: "history"; id: number; object: string; port: string } & HistoryQuery)
  | ({ op: "remove"; id: number; object: string } & OnBehalf);

/** Receives a stream. An input gives what it is linked to. */
export interface OpenOptions {
  /** Audio and video that have waited for longer are left out. */
  maxLatencyMs?: number;
}

export type ClientMessage =
  | CommonMessage
  | {
      op: "hello";
      protocol: number;
      uid: string;
      name?: string;
      instance?: string;
      /** Proves the uid. A client gets it when it is approved. */
      key?: string;
      /** What the administrator is asked to permit. */
      wants?: Wants;
    }
  /** Makes this client the first administrator, with the code that the hub has printed. */
  | { op: "setup"; id: number; code: string }
  | { op: "type.define"; id: number; def: TypeDef | Definition }
  | { op: "describe"; id: number; type?: TypeId; object?: string }
  | ({ op: "share"; id: number; type: TypeId } & ShareOptions)
  /** Gives an own object another name, description or labels, while it is shared. An empty description removes it. */
  | { op: "rename"; id: number; object: string; name?: string; description?: string; labels?: Record<string, string> }
  /** Gives an own object another type, while it is shared (DESIGN 7.4). */
  | { op: "retype"; id: number; object: string; type: TypeId }
  /** Asks for the saved values of an own object, before it is shared. */
  | { op: "stored"; id: number; key: string }
  | { op: "offer"; id: number; type: TypeId; label?: string; category?: string }
  | { op: "offer.remove"; id: number; type: TypeId }
  | ({ op: "create"; id: number; type: TypeId; ins?: Record<string, Json> } & Partial<ShareOptions> & OnBehalf)
  | ({ op: "discover"; id: number } & DiscoverQuery)
  | { op: "watch"; id: number; topic: WatchTopic }
  | ({ op: "set"; id: number; object: string; port: string } & Update & OnBehalf)
  | ({ op: "call"; id: number; object: string; call: string; args?: Json } & OnBehalf)
  /** Makes the call that a call output of an own object is linked to. */
  | { op: "call.linked"; id: number; object: string; caller: string; args?: Json }
  /** Nothing more is done for the one who asked. */
  | { op: "pass.end"; pass: string }
  /** Which of these objects may the one who asked read, or something else? For `create`, these are types. */
  | ({ op: "may"; id: number; action: Action; objects: string[] } & OnBehalf)
  /** The one who asked lets an own object go on doing things for them. */
  | { op: "mandate"; id: number; object: string; pass: string; agent?: string }
  /** This client answers for the history of these ports. An empty list ends it. */
  | { op: "history.provide"; id: number; object: string; ports: string[] }
  | ({ op: "link"; id: number; from: string; to: string; exclusive?: boolean } & OnBehalf)
  | { op: "unlink"; id: number; link: string }
  | ({ op: "open"; id: number; object: string; port: string } & OpenOptions)
  /** With an id: asks for a ticket. With the ticket: the first message on the connection for streams. */
  | { op: "streams"; id: number }
  | { op: "streams"; ticket: string };

/** The part of a discover or watch answer that differs by what is being watched. */
export interface Found {
  object?: Descriptor;
  type?: ResolvedType;
  offer?: Offer;
  link?: LinkInfo;
}

export type HubMessage =
  | CommonMessage
  | { op: "hello"; protocol: number; uid: string; time: number; permissions: Permissions }
  /** Instead of hello: the administrator must approve, and can compare the code. */
  | { op: "waiting"; code: string; canSetUp: boolean }
  /** The client must keep this, and send it in hello from now on. */
  | { op: "key"; key: string }
  | { op: "permissions"; permissions: Permissions }
  /** The client has added something to a type that objects of its own have (DESIGN 7.4). */
  | { op: "type.changed"; type: ResolvedType }
  /** The client may no longer share an object, or offer a type. */
  | { op: "withdrawn"; object?: string; offer?: TypeId }
  | ({ op: "added" | "changed" | "removed"; sub: number } & Found)
  | ({
      op: "set";
      id: number;
      object: string;
      port: string;
      by: Identity;
      /** The client that does it for them. */
      through?: Identity;
      /** The port that the value comes from, if a link set it. */
      source?: string;
      stale?: boolean;
    } & Update)
  /** Somebody receives this stream now. Its frames must have this channel. */
  | { op: "open"; id: number; object: string; port: string; channel: number }
  /** The connection for streams is ready. */
  | { op: "streams" }
  /** An input is stale, or no longer, because the source of its link is. */
  | { op: "in.stale"; object: string; port: string; source: string; stale: boolean }
  /** A link to an input is gone. */
  | { op: "in.unlinked"; object: string; port: string; source: string }
  /**
   * `may` has the permissions of `by` that are not about types. With the `pass`, the owner can do
   * something for them. It ends with the result, unless that has `keep: true`.
   */
  | {
      op: "call";
      id: number;
      object: string;
      call: string;
      args: Json;
      by: Identity;
      through?: Identity;
      may: Flag[];
      pass?: string;
      source?: string;
    }
  | ({ op: "create"; id: number; type: TypeId; ins: Record<string, Json>; by: Identity; through?: Identity } & ShareOptions);

export type Message = ClientMessage | HubMessage;

/** Splits "esp32-a1b2c3/ceiling#outs.on" into the object and the port. */
export function splitPortRef(ref: string): { object: string; port: string } {
  const at = ref.lastIndexOf("#");
  return { object: ref.slice(0, at), port: ref.slice(at + 1) };
}
