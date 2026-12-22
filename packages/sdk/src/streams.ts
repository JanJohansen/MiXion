// Streams (DESIGN 10): text, audio and other values that are sent on at once, and are
// not kept. They have a connection of their own, so that a large picture cannot delay a button.

import {
  type ErrorCode,
  isRealtime,
  LATENCY_MS,
  MixionError,
  MOST_WAITING,
  type OpenOptions,
  readFrame,
  isWhole,
  readPicture,
  readAudioFrame,
  StreamOutlet,
  type StreamType,
  writeFrame,
  writePicture,
  writeAudioFrame,
} from "@mixion/core";
import type { Client } from "./client";
import type { StreamWire } from "./transport";
import type { StreamFrame, StreamListener, StreamOptions } from "./typed";

const RETRY_MS = 1000;
const NEEDS: Record<StreamType["type"], string> = {
  text: "a text",
  records: "a record",
  audio: "audio, with sampleRate, channels and samples",
  video: "a picture, with format and data",
  bytes: "bytes",
};

interface Receiver {
  onFrame(frame: ReturnType<typeof readFrame>): void;
  onLost(): void;
}

/** The connection for streams, which is there only if it is needed. */
export class StreamConnection {
  #wire: StreamWire | null = null;
  #outlet: StreamOutlet | null = null;
  #isWanted = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  readonly #receivers = new Map<number, Set<Receiver>>();
  /** Those that send something themselves, and must say so on each new connection. */
  readonly #sources = new Set<() => void>();

  constructor(readonly client: Client) {}

  /** Null until the connection is ready. */
  get outlet(): StreamOutlet | null {
    return this.#outlet;
  }

  need(): void {
    this.#isWanted = true;
    this.restart();
  }

  restart(): void {
    const { wire } = this.client;
    if (!this.#isWanted || !wire || this.#wire) return;
    clearTimeout(this.#timer);
    const opened = wire.openStreams(
      {
        onOpen: () => {
          if (this.#wire !== opened) return;
          this.#outlet = new StreamOutlet(opened);
          for (const tell of [...this.#sources]) tell();
        },
        onMessage: (message) => this.#wire === opened && this.client.receiveStreamMessage(message),
        onFrame: (bytes) => this.#wire === opened && this.#onFrame(bytes),
        onClose: () => {
          if (this.#wire !== opened) return;
          this.stop();
          this.#timer = setTimeout(() => this.restart(), RETRY_MS);
        },
      },
      async () => (await this.client.request({ op: "streams" })).ticket as string,
    );
    this.#wire = opened;
  }

  /** The control connection is gone, and with it everything that was open. */
  stop(): void {
    clearTimeout(this.#timer);
    const wire = this.#wire;
    this.#wire = null;
    this.#outlet = null;
    const lost = [...this.#receivers.values()].flatMap((receivers) => [...receivers]);
    this.#receivers.clear();
    for (const receiver of lost) receiver.onLost();
    wire?.close();
  }

  receive(channel: number, receiver: Receiver): () => void {
    const receivers = this.#receivers.get(channel) ?? new Set();
    this.#receivers.set(channel, receivers.add(receiver));
    return () => {
      receivers.delete(receiver);
      if (receivers.size === 0 && this.#receivers.get(channel) === receivers) this.#receivers.delete(channel);
    };
  }

  /** Calls `tell` now, if it can send, and again after the connection has been away. */
  addSource(tell: () => void): () => void {
    this.#sources.add(tell);
    this.need();
    if (this.#outlet) tell();
    return () => this.#sources.delete(tell);
  }

  #onFrame(bytes: Uint8Array): void {
    const frame = readFrame(bytes);
    for (const receiver of [...(this.#receivers.get(frame.channel) ?? [])]) receiver.onFrame(frame);
  }
}

/** Receives a stream until the result is called. Nobody sends anything if nobody receives. */
export function listen(
  client: Client,
  object: string,
  port: string,
  listener: StreamListener<any>,
  { onOpen, onClose, ...options }: StreamOptions = {},
  onRefused: (error: MixionError) => void = (error) => client.onWarning(`${object}#${port}: ${error.message}`),
): () => void {
  let stopFrames: (() => void) | null = null;
  const close = (code: ErrorCode) => {
    if (!stopFrames) return;
    stopFrames();
    stopFrames = null;
    onClose?.(code);
  };
  client.streams.need();
  const { result, stop } = client.declare({
    build: () => ({ op: "open", object, port, ...options }),
    onMessage: (message) => {
      if (message.op === "closed") {
        close(message.code);
        if (message.code === "too_slow") stop();
      }
      if (message.op !== "opened") return;
      stopFrames?.();
      const { channel, type, run, seq } = message;
      const decode = decoderOf(type as StreamType["type"]);
      stopFrames = client.streams.receive(channel!, {
        onFrame({ data, channel: _, ...about }) {
          try {
            listener(decode(data), { run, ...about });
          } catch (error) {
            client.onWarning(`A listener to ${object}#${port} failed: ${(error as Error).stack}`);
          }
        },
        onLost: () => close("offline"),
      });
      onOpen?.(run, seq);
    },
    onOffline: () => close("offline"),
  });
  result.catch(onRefused);
  return () => {
    stopFrames?.();
    stopFrames = null;
    stop();
  };
}

/** The same as a loop. Audio and video that have waited for longer than `maxLatencyMs` are left out. */
export async function* read(client: Client, object: string, port: string, options: OpenOptions): AsyncGenerator<StreamFrame<any>, void> {
  const queue: { frame: StreamFrame<any>; arrived: number }[] = [];
  let wake = (): void => {};
  let problem: MixionError | null = null;
  const fail = (error: MixionError) => {
    problem = error;
    wake();
  };
  const stop = listen(
    client,
    object,
    port,
    (data, info) => {
      queue.push({ frame: { data, ...info }, arrived: Date.now() });
      wake();
    },
    {
      ...options,
      onClose: (code) => {
        if (code === "too_slow") fail(new MixionError(code, `${object}#${port} was ended, since it was not received fast enough`));
      },
    },
    fail,
  );
  try {
    while (true) {
      for (let next = queue.shift(); next; next = queue.shift()) {
        if (options.maxLatencyMs === undefined || Date.now() - next.arrived <= options.maxLatencyMs) yield next.frame;
      }
      if (problem) throw problem;
      await new Promise<void>((resolve) => (wake = resolve));
    }
  } finally {
    stop();
  }
}

/** An output of an object that this program shares. */
export class StreamSource {
  readonly #demandListeners = new Set<(demand: { active: boolean }) => void>();
  #active: { sub: number; channel: number; remove: () => void } | null = null;
  #isDemandTold = false;
  #seq = 0;
  /** A picture was left out, and those that come need it. */
  #isSkipping = false;
  #hasWarned = false;

  constructor(
    readonly client: Client,
    readonly ref: string,
    readonly type: StreamType,
  ) {}

  get sub(): number | null {
    return this.#active?.sub ?? null;
  }

  get isActive(): boolean {
    return this.#isDemandTold;
  }

  onDemand(listener: (demand: { active: boolean }) => void): () => void {
    this.#demandListeners.add(listener);
    if (this.#isDemandTold) listener({ active: true });
    return () => this.#demandListeners.delete(listener);
  }

  start(sub: number, channel: number): void {
    this.stop();
    const active = { sub, channel, remove: () => {} };
    this.#active = active;
    this.#hasWarned = false;
    active.remove = this.client.streams.addSource(() => {
      // The first frame may be written by the listeners, so this must be told before.
      this.client.streams.outlet!.send({ op: "opened", sub, run: this.client.run, seq: this.#seq });
      this.#isSkipping = this.type.type === "video";
      this.#tell(true);
    });
    if (this.#active !== active) active.remove();
  }

  stop(): void {
    this.#active?.remove();
    this.#active = null;
    this.#tell(false);
  }

  /** Is left out if nobody receives it. It still gets a number, so that the Recorder knows. */
  write(data: any, { time = this.client.now(), start = false, end = false }: { time?: number; start?: boolean; end?: boolean } = {}): void {
    this.#seq = (this.#seq + 1) >>> 0;
    if (this.type.type === "video" && data?.data instanceof Uint8Array && isWhole(data)) start = true;
    const { outlet } = this.client.streams;
    if (!this.#active || !outlet) return;
    if (isRealtime(this.type)) {
      if (outlet.delayMs > LATENCY_MS || outlet.waiting > MOST_WAITING) this.#isSkipping = true;
      else if (this.type.type === "audio" || start) this.#isSkipping = false;
      if (this.#isSkipping) return;
    } else if (outlet.waiting > MOST_WAITING) {
      if (!this.#hasWarned) this.client.onWarning(`Parts of ${this.ref} are lost, since the connection is too slow`);
      this.#hasWarned = true;
      return;
    }
    const bytes = this.#encode(data);
    outlet.send(writeFrame({ channel: this.#active.channel, seq: this.#seq, time, start, end }, bytes));
  }

  #encode(data: any): Uint8Array {
    const { type } = this.type;
    if (type === "text" && typeof data === "string") return new TextEncoder().encode(data);
    if (type === "records") return new TextEncoder().encode(JSON.stringify(data));
    if (type === "audio" && data?.samples instanceof Int16Array) return writeAudioFrame(data);
    if (type === "video" && data?.data instanceof Uint8Array) return writePicture(data);
    if (type === "bytes" && ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    throw new MixionError("invalid_value", `${this.ref} needs ${NEEDS[type]}`);
  }

  #tell(active: boolean): void {
    if (this.#isDemandTold === active) return;
    this.#isDemandTold = active;
    for (const listener of [...this.#demandListeners]) listener({ active });
  }
}

function decoderOf(type: StreamType["type"]): (data: Uint8Array) => unknown {
  const text = (data: Uint8Array) => new TextDecoder().decode(data);
  if (type === "text") return text;
  if (type === "audio") return readAudioFrame;
  if (type === "video") return readPicture;
  return type === "records" ? (data) => JSON.parse(text(data)) : (data) => data;
}
