// Passes streams on from their sources to those who receive them (DESIGN 10).
//
// Nothing is kept: a frame goes to those who receive the stream at that moment. A source runs only
// while there is somebody, and then sends each frame once, however many they are.

import { type ErrorCode, MixionError } from "./errors";
import { readFrame } from "./frames";
import { type HubMessage, type Identity, splitPortRef } from "./protocol";
import { isStream, type Json, type PortType } from "./types";
import type { PlainObject } from "./util";
import { checkValue } from "./values";

declare class TextDecoder {
  decode(data: Uint8Array): string;
}

/** The second connection of a client, which only has streams. */
export interface StreamSink {
  send(data: Uint8Array | object): void;
  /** How many bytes have not been sent yet. */
  waiting(): number;
}

/** One end of a stream: the client that has the source, or one that receives. */
export interface StreamClient {
  readonly uid: string;
  readonly identity: Identity;
  /** Null until the client has opened its connection for streams. */
  readonly streams: StreamOutlet | null;
  nextId(): number;
  send(message: HubMessage): void;
}

export interface StreamContext {
  /** Null while the object is offline, or lacks the port. */
  ownerOf(object: string, port: string): StreamClient | null;
  typeOf(ref: string): PortType | undefined;
  /** The output that a linked input follows, or null. An output is its own source. */
  sourceOf(ref: string): string | null;
  mayRead(by: Identity, object: string): boolean;
}

/** Audio that is later than this is worse than a hole. The receiver can choose another limit. */
export const LATENCY_MS = 500;
/** Above this, nobody can say how late it will be. */
export const MOST_WAITING = 8 * 1024 * 1024;

export const isRealtime = (type: Pick<PortType, "type">) => type.type === "audio" || type.type === "video";

/** Knows for how long data has waited, which the number of bytes does not tell. */
export class StreamOutlet {
  #total = 0;
  #pending: { end: number; time: number }[] = [];

  constructor(readonly sink: StreamSink) {}

  send(data: Uint8Array | HubMessage): void {
    // What was sent before has left, and must not seem to wait when something else does.
    if (this.sink.waiting() === 0) this.#pending = [];
    this.sink.send(data);
    if (!(data instanceof Uint8Array)) return;
    this.#total += data.length;
    if (this.sink.waiting() > 0) this.#pending.push({ end: this.#total, time: Date.now() });
    else this.#pending = [];
  }

  get waiting(): number {
    return this.sink.waiting();
  }

  /** How long the oldest frame has waited. */
  get delayMs(): number {
    const sent = this.#total - this.sink.waiting();
    while (this.#pending.length > 0 && this.#pending[0]!.end <= sent) this.#pending.shift();
    return this.#pending.length > 0 ? Date.now() - this.#pending[0]!.time : 0;
  }
}

interface Reader {
  session: StreamClient;
  sub: number;
  ref: string;
  maxLatencyMs: number;
  source: Source | null;
  /** It was too slow, and must open the stream again. */
  isEnded: boolean;
  /** Waits for a frame that does not need the ones before. */
  isSkipping: boolean;
}

/** An output that somebody receives from. */
interface Source {
  ref: string;
  readers: Set<Reader>;
  type: PortType;
  /** Set from when the owner is asked to send, and until it goes away. */
  upstream: { owner: StreamClient; sub: number; channel: number } | null;
  /** Set while the owner sends. */
  position: { run: string; seq: number } | null;
}

export class Streams {
  readonly #readers = new Set<Reader>();
  readonly #sources = new Map<string, Source>();
  readonly #channels = new Map<number, Source>();
  #lastChannel = 0;

  constructor(readonly context: StreamContext) {}

  /** The number of streams that somebody receives now. */
  get count(): number {
    return this.#channels.size;
  }

  /** Returns a function that ends it. */
  open(session: StreamClient, sub: number, ref: string, maxLatencyMs = LATENCY_MS): () => void {
    const reader: Reader = { session, sub, ref, maxLatencyMs, source: null, isEnded: false, isSkipping: false };
    this.#readers.add(reader);
    this.#refresh(reader);
    return () => {
      this.#readers.delete(reader);
      this.#detach(reader);
    };
  }

  /** For when a connection, a link or a permission has changed. */
  refresh(isConcerned: (reader: { session: StreamClient; ref: string }) => boolean = () => true): void {
    for (const reader of [...this.#readers]) if (isConcerned(reader)) this.#refresh(reader);
  }

  /** An object is there again, or for the first time. */
  objectOnline(object: string): void {
    this.refresh(({ ref }) => splitPortRef(ref).object === object);
    for (const source of this.#sources.values()) {
      if (splitPortRef(source.ref).object === object) this.#start(source);
    }
  }

  objectOffline(object: string): void {
    for (const source of this.#sources.values()) {
      if (splitPortRef(source.ref).object === object) this.#stop(source, "offline");
    }
  }

  /** A client has got, or has lost, its connection for streams. */
  outletChanged(session: StreamClient): void {
    for (const source of this.#sources.values()) {
      if (source.upstream?.owner !== session || session.streams) continue;
      // The owner tells when it sends again.
      source.position = null;
      this.#tellClosed(source, "offline");
    }
    this.refresh((reader) => reader.session === session);
  }

  /** From the owner, on its connection for streams, before the first frame. */
  opened(session: StreamClient, sub: unknown, run: string, seq: number): void {
    for (const source of this.#sources.values()) {
      if (source.upstream?.owner !== session || source.upstream.sub !== sub) continue;
      source.position = { run, seq };
      for (const reader of source.readers) this.#tellOpened(reader);
    }
  }

  frame(session: StreamClient, bytes: Uint8Array): void {
    const { channel, seq, start, data } = readFrame(bytes);
    const source = this.#channels.get(channel);
    // It was stopped while the frame was on its way.
    if (!source?.position || source.upstream?.owner !== session) return;
    source.position.seq = seq;
    if (source.type.type === "records") checkRecord(source.type.items, data, source.ref);
    /** A client can receive the same stream in several places, and gets each frame once. */
    const sent = new Set<StreamClient>();
    const mustBeNow = isRealtime(source.type);
    for (const reader of [...source.readers]) {
      const outlet = reader.session.streams;
      if (!outlet) continue;
      const isLate = outlet.waiting > MOST_WAITING || (mustBeNow && outlet.delayMs > reader.maxLatencyMs);
      if (isLate && !mustBeNow) {
        reader.isEnded = true;
        this.#detach(reader, "too_slow");
        continue;
      }
      if (isLate) reader.isSkipping = true;
      // Audio can go on anywhere, but a picture may need the ones before.
      else if (source.type.type === "audio" || start) reader.isSkipping = false;
      if (reader.isSkipping || sent.has(reader.session)) continue;
      sent.add(reader.session);
      outlet.send(bytes);
    }
  }

  #refresh(reader: Reader): void {
    const { session, ref, isEnded } = reader;
    const isPossible = !isEnded && session.streams !== null && this.context.mayRead(session.identity, splitPortRef(ref).object);
    const wanted = isPossible ? this.context.sourceOf(ref) : null;
    if (reader.source?.ref === wanted) return;
    this.#detach(reader, "offline");
    const type = wanted && this.context.typeOf(wanted);
    if (!wanted || !type || !isStream(type)) return;
    let source = this.#sources.get(wanted);
    if (!source) {
      source = { ref: wanted, readers: new Set(), type, upstream: null, position: null };
      this.#sources.set(wanted, source);
    }
    source.readers.add(reader);
    reader.source = source;
    reader.isSkipping = type.type === "video";
    if (source.position) this.#tellOpened(reader);
    this.#start(source);
  }

  /** `code` is told to the reader, if it has received something. */
  #detach(reader: Reader, code?: ErrorCode): void {
    const { source } = reader;
    if (!source) return;
    reader.source = null;
    source.readers.delete(reader);
    if (code && source.position) tellClosed(reader, code);
    if (source.readers.size > 0) return;
    this.#sources.delete(source.ref);
    const { upstream } = source;
    this.#stop(source, "offline");
    upstream?.owner.send({ op: "stop", sub: upstream.sub });
  }

  #start(source: Source): void {
    if (source.upstream) return;
    const { object, port } = splitPortRef(source.ref);
    const owner = this.context.ownerOf(object, port);
    if (!owner) return;
    const channel = ++this.#lastChannel;
    source.upstream = { owner, sub: owner.nextId(), channel };
    this.#channels.set(channel, source);
    owner.send({ op: "open", id: source.upstream.sub, object, port, channel });
  }

  #stop(source: Source, code: ErrorCode): void {
    if (source.upstream) this.#channels.delete(source.upstream.channel);
    source.upstream = null;
    if (source.position) this.#tellClosed(source, code);
    source.position = null;
  }

  #tellOpened({ session, sub, ref, source }: Reader): void {
    const { port } = splitPortRef(ref);
    const { position, upstream, type } = source!;
    session.streams?.send({ op: "opened", sub, port, type: type.type, channel: upstream!.channel, ...position! });
  }

  #tellClosed(source: Source, code: ErrorCode): void {
    for (const reader of source.readers) tellClosed(reader, code);
  }
}

function tellClosed({ session, sub, ref }: Reader, code: ErrorCode): void {
  session.streams?.send({ op: "closed", sub, port: splitPortRef(ref).port, code });
}

function checkRecord(type: PortType, data: Uint8Array, ref: string): void {
  let value: PlainObject | Json;
  try {
    value = JSON.parse(new TextDecoder().decode(data));
  } catch {
    throw new MixionError("invalid_value", `${ref} sent a record that is not JSON`);
  }
  const problem = checkValue(type, value);
  if (problem) throw new MixionError("invalid_value", `${ref} sent a record that does not fit`, [problem]);
}
