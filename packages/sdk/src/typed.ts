// What handles look like to TypeScript. Types known when the program is written get exact
// ports and values. For other types, use `object.port("outs.on")`, which is checked when used.

import type { Asker, Behalf } from "./asker";
import type {
  Descriptor,
  Entry,
  ErrorCode,
  Flag,
  Gap,
  HistoryPage,
  HistoryQuery,
  Identity,
  OpenOptions,
  ResolvedType,
  Picture,
  AudioFrame,
  STANDARD_TYPES,
} from "@mixion/core";

// --- From a definition to the types of its values ---

declare const definition: unique symbol;

/** A type id, such as "acme.Lamp@1", that also carries its definition for TypeScript. */
export type TypeRef<D> = string & { readonly [definition]: D };

type StandardTypes = {
  [D in (typeof STANDARD_TYPES)[number] as `${D["name"]}@${D["version"]}`]: D;
};

/** Stands for a type that is not known until run time. */
type Unknown = { unknown: true };

/** Offers the ids of the standard types as completions, but accepts any text. */
export type TypeName = keyof StandardTypes | (string & {});

export type DefinitionOf<T> = T extends { readonly [definition]: infer D }
  ? D
  : T extends keyof StandardTypes
    ? StandardTypes[T]
    : Unknown;

export type ValueOf<T> =
  T extends "boolean" ? boolean
  : T extends "integer" | "number" | "time" ? number
  : T extends "string" | "color" | "ref" ? string
  : T extends string ? any
  : T extends { type: "enum"; options: readonly (infer O)[] } ? O
  : T extends { type: "struct"; fields: infer F } ? Fields<F>
  : T extends { type: "list"; items: infer I } ? ValueOf<I>[]
  : T extends { type: "map"; items: infer I } ? Record<string, ValueOf<I>>
  : T extends { type: infer N extends string } ? ValueOf<N>
  : any;

type Simplify<T> = { -readonly [K in keyof T]: T[K] };

/** Fields with a default can be left out. */
type Fields<F> = Simplify<
  { [K in keyof F as F[K] extends { default: unknown } ? never : K]: ValueOf<F[K]> } & {
    [K in keyof F as F[K] extends { default: unknown } ? K : never]?: ValueOf<F[K]>;
  }
>;

/** The type of each value of a stream, or `never` if the port has a value. */
type StreamData<T> =
  T extends "text" | { type: "text" } ? string
  : T extends { type: "records"; items: infer I } ? ValueOf<I>
  : T extends "audio" | { type: "audio" } ? AudioFrame
  : T extends "video" | { type: "video" } ? Picture
  : T extends "bytes" | { type: "bytes" } ? Uint8Array
  : never;

type FieldsIn<P, K extends string> = P extends { [key in K]: infer F } ? Fields<F> : {};
type Intersection<U> = (U extends unknown ? (item: U) => void : never) extends (all: infer I) => void
  ? I
  : never;

type ParentIds<D> = D extends { extends: infer E } ? (E extends readonly (infer I)[] ? I : E) : never;
type Section<D, K extends string> = (D extends { [key in K]: infer P } ? P : {}) &
  ([ParentIds<D>] extends [never] ? {} : Intersection<ParentSection<ParentIds<D>, K>>);
type ParentSection<I, K extends string> = I extends unknown
  ? DefinitionOf<I> extends Unknown
    ? {}
    : Section<DefinitionOf<I>, K>
  : never;

/** The values of all inputs, or all outputs, of a type. */
export type PortValues<D, K extends "ins" | "outs"> = {
  [N in keyof Section<D, K> as [StreamData<Section<D, K>[N]>] extends [never] ? N : never]: ValueOf<Section<D, K>[N]>;
};

// --- Ports ---

export interface ValueInfo {
  /** The owner, or the source the value comes from, is offline. */
  stale: boolean;
  run: string;
  seq: number;
  time: number;
}

/** Where a change comes from. */
export interface Cause {
  by: Identity;
  /** The port that a link took the value or event from, such as "knob-1/main#outs.value". */
  source?: string;
  stale: boolean;
}

/** Who makes a call. */
export interface CallCause extends Omit<Cause, "stale"> {
  /** Their permissions that are not about types, such as "system". */
  may: Flag[];
  /** The client that makes the call for them. */
  through?: Identity;
  /** To do something for them, which needs the permission `act`. It ends with the call, unless it is kept. */
  asker?: Asker;
}

export interface SubscribeOptions {
  /** The highest number of updates per second. The latest value always arrives. */
  maxHz?: number;
  /**
   * The owner has started to send, also after it has been away. `seq` is the number of its latest
   * value or event, so anybody who has that one already has missed nothing.
   */
  onStart?: (run: string, seq: number) => void;
}

export interface FollowOptions {
  /** How many earlier entries to start with. */
  last?: number;
}

type Stop = () => void;

interface Recorded<T> {
  /** "object#port", as used by `hub.link`. */
  readonly ref: string;
  history(query?: HistoryQuery): Promise<HistoryPage>;
  /** Earlier entries, then live ones, each exactly once. A period that was missed is a gap. */
  follow(options?: FollowOptions): AsyncGenerator<(Entry & { value: T }) | Gap, void>;
}

export interface Readable<T> extends Recorded<T> {
  /** Calls `listener` with the current value, and again each time it changes or becomes stale. */
  subscribe(
    listener: (value: T | null, info: ValueInfo) => void,
    options?: SubscribeOptions,
  ): Stop;
  /** Reads the value once. */
  get(): Promise<T | null>;
}

export interface RemoteIn<T> extends Readable<T> {
  /** `null` sets it back to its default. */
  set(value: T | null): Promise<void>;
  /** Changes a part of a struct or map. `null` deletes. */
  patch(change: unknown): Promise<void>;
}

export type RemoteOut<T> = Readable<T>;

export interface RemoteEvent<T> extends Recorded<T> {
  subscribe(listener: (data: T, info: ValueInfo) => void, options?: Omit<SubscribeOptions, "maxHz">): Stop;
}

export interface RemoteCall<A, R> {
  /** The hub fills in the values with a default that an older program does not return. */
  (...args: {} extends A ? [args?: A] : [args: A]): Promise<Required<R>>;
  readonly ref: string;
}

/** A call output. Only the owner of the object can make the call. */
export interface RemoteCaller {
  /** "object#port", as used by `hub.link`. */
  readonly ref: string;
}

interface Demand {
  /** Calls `listener` when the first receiver comes, and when the last one leaves. */
  onDemand(listener: (demand: { active: boolean }) => void): Stop;
}

// --- Streams ---

export interface FrameInfo {
  run: string;
  /** Counts the frames. A hole tells that some were left out, or that nobody received them. */
  seq: number;
  /** When it was made. */
  time: number;
  /** Something begins here, such as an answer. */
  start: boolean;
  /** What began is complete. More can come. */
  end: boolean;
}
export type StreamFrame<T> = FrameInfo & { data: T };
export type StreamListener<T> = (data: T, info: FrameInfo) => void;

export interface StreamOptions extends OpenOptions {
  /** Somebody sends now. `seq` is the number of the latest frame before this. */
  onOpen?: (run: string, seq: number) => void;
  /**
   * Nobody sends any more, for now: `onOpen` tells if it begins again. With "too_slow", it does
   * not, since this program did not receive fast enough.
   */
  onClose?: (code: ErrorCode) => void;
}

/** Values that are sent on at once, and are not kept. An input gives those of what it is linked to. */
export interface RemoteStream<T> {
  readonly ref: string;
  /** Calls `listener` with each value from now on. The source may run only while somebody listens. */
  listen(listener: StreamListener<T>, options?: StreamOptions): Stop;
  /** The same as a loop: `for await (const { data } of port.open())`. It ends when the loop is left. */
  open(options?: OpenOptions): AsyncGenerator<StreamFrame<T>, void>;
  /** For `records` that the Recorder keeps. */
  history(query?: HistoryQuery): Promise<HistoryPage>;
}

export interface OwnedStream<T> extends RemoteStream<T>, Demand {
  /** Somebody receives it now. */
  readonly isActive: boolean;
  /** Sends a value to those who receive now, and to nobody else. */
  write(data: T, info?: Partial<Pick<FrameInfo, "time" | "start" | "end">>): void;
}

type PortFor<P, Stream, Value> = [StreamData<P>] extends [never] ? Value : Stream;

export interface OwnedIn<T> extends RemoteIn<T> {
  readonly value: T | null;
  readonly stale: boolean;
  /**
   * For inputs with `multi`: the latest value from each link. `isDefault` tells that what is linked
   * has no value, so that this is the default of the input.
   */
  readonly sources: ReadonlyMap<string, { value: T | null; stale: boolean; isDefault?: boolean }>;
  /**
   * Calls `listener` each time the value changes, but not with the value it has now. A change
   * that came before the first listener is not lost: that listener is told about it.
   */
  onChange(listener: (value: T | null, cause: Cause) => void): Stop;
  /** Calls `listener` when anything is different: the value, `stale` or `sources`. */
  onUpdate(listener: () => void): Stop;
}

export interface OwnedOut<T> extends Readable<T>, Demand {
  readonly value: T | null;
  set(value: T | null, options?: { stale?: boolean }): void;
  patch(change: unknown): void;
}

export interface OwnedEvent<T> extends RemoteEvent<T>, Demand {
  emit(...data: {} extends T ? [data?: T] : [data: T]): void;
}

export interface OwnedCall<A, R> extends RemoteCall<A, R> {
  /** Arguments that the caller leaves out have their defaults. */
  handle(
    handler: (args: Required<A>, caller: CallCause) => HandlerResult<R> | Promise<HandlerResult<R>>,
  ): void;
}

/** Makes the call that a link has chosen. Fails with "not_linked" if there is no link. */
export interface OwnedCaller<A, R> extends RemoteCaller {
  (...args: {} extends A ? [args?: A] : [args: A]): Promise<Required<R>>;
}

type HandlerResult<R> = {} extends R ? R | void : R;

// --- Objects ---

type AnyPorts<P> = Record<string, P>;
type IsUnknown<D> = D extends Unknown ? true : false;

interface ObjectInfo {
  readonly id: string;
  readonly descriptor: Descriptor;
  readonly type: string;
  readonly name: string;
  readonly labels: Record<string, string>;
  readonly online: boolean;
  /** False if the type has this port, but the object lacks it because its program is older. */
  has(port: string): boolean;
  /** The full definition, with everything it inherits. */
  describe(): Promise<ResolvedType>;
  /** Removes an object that was made from an offer, or one of your own. */
  remove(): Promise<void>;
}

/** Without a known type, a stream is found with `port`: `object.port("outs.audio").listen(…)`. */
export interface RemoteObject<D = Unknown> extends ObjectInfo {
  readonly ins: IsUnknown<D> extends true ? AnyPorts<RemoteIn<any>>
    : { readonly [K in keyof Section<D, "ins">]: PortFor<Section<D, "ins">[K],
        RemoteStream<StreamData<Section<D, "ins">[K]>>, RemoteIn<ValueOf<Section<D, "ins">[K]>>> };
  readonly outs: IsUnknown<D> extends true ? AnyPorts<RemoteOut<any>>
    : { readonly [K in keyof Section<D, "outs">]: PortFor<Section<D, "outs">[K],
        RemoteStream<StreamData<Section<D, "outs">[K]>>, RemoteOut<ValueOf<Section<D, "outs">[K]>>> };
  readonly events: IsUnknown<D> extends true ? AnyPorts<RemoteEvent<any>>
    : { readonly [K in keyof Section<D, "events">]: RemoteEvent<FieldsIn<Section<D, "events">[K], "data">> };
  readonly calls: IsUnknown<D> extends true ? AnyPorts<RemoteCall<any, any>>
    : { readonly [K in keyof Section<D, "calls">]:
        RemoteCall<FieldsIn<Section<D, "calls">[K], "args">, FieldsIn<Section<D, "calls">[K], "result">> };
  readonly callers: IsUnknown<D> extends true ? AnyPorts<RemoteCaller> : { readonly [K in keyof Section<D, "callers">]: RemoteCaller };
  /** An input or output by its full name, such as "outs.on". */
  port(name: `ins.${string}`): RemoteIn<any> & RemoteStream<any>;
  port(name: `outs.${string}`): RemoteOut<any> & RemoteStream<any>;
  port(name: `events.${string}`): RemoteEvent<any>;
  port(name: `calls.${string}`): RemoteCall<any, any>;
  port(name: `callers.${string}`): RemoteCaller;
  /** The same object, where everything is done for somebody else. */
  as(behalf: Behalf): RemoteObject<D>;
}

export interface OwnedObject<D = Unknown> extends ObjectInfo {
  readonly ins: IsUnknown<D> extends true ? AnyPorts<OwnedIn<any> & RemoteStream<any>>
    : { readonly [K in keyof Section<D, "ins">]: PortFor<Section<D, "ins">[K],
        RemoteStream<StreamData<Section<D, "ins">[K]>>, OwnedIn<ValueOf<Section<D, "ins">[K]>>> };
  readonly outs: IsUnknown<D> extends true ? AnyPorts<OwnedOut<any> & OwnedStream<any>>
    : { readonly [K in keyof Section<D, "outs">]: PortFor<Section<D, "outs">[K],
        OwnedStream<StreamData<Section<D, "outs">[K]>>, OwnedOut<ValueOf<Section<D, "outs">[K]>>> };
  readonly events: IsUnknown<D> extends true ? AnyPorts<OwnedEvent<any>>
    : { readonly [K in keyof Section<D, "events">]: OwnedEvent<FieldsIn<Section<D, "events">[K], "data">> };
  readonly calls: IsUnknown<D> extends true ? AnyPorts<OwnedCall<any, any>>
    : { readonly [K in keyof Section<D, "calls">]:
        OwnedCall<FieldsIn<Section<D, "calls">[K], "args">, FieldsIn<Section<D, "calls">[K], "result">> };
  readonly callers: IsUnknown<D> extends true ? AnyPorts<OwnedCaller<any, any>>
    : { readonly [K in keyof Section<D, "callers">]:
        OwnedCaller<FieldsIn<Section<D, "callers">[K], "args">, FieldsIn<Section<D, "callers">[K], "result">> };
  /** Gives it another name, description or labels. What is linked to it stays linked. An empty description removes it. */
  rename(change: { name?: string; description?: string; labels?: Record<string, string> }): Promise<void>;
  /** Gives it another type. The ports that both have go on as before (DESIGN 7.4). */
  retype(type: string): Promise<void>;
  /** Its type as it is now. */
  describe(): Promise<ResolvedType>;
  port(name: `ins.${string}`): OwnedIn<any> & RemoteStream<any>;
  port(name: `outs.${string}`): OwnedOut<any> & OwnedStream<any>;
  port(name: `events.${string}`): OwnedEvent<any>;
  port(name: `calls.${string}`): OwnedCall<any, any>;
  port(name: `callers.${string}`): OwnedCaller<any, any>;
}
