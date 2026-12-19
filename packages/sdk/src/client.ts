// The connection to the hub: requests, and declarations that are repeated after a reconnect.

import {
  type ClientMessage,
  type ErrorCode,
  EVERYTHING,
  type HubMessage,
  MixionError,
  type Permissions,
  PROTOCOL_VERSION,
  randomId,
  type Wants,
} from "@mixion/core";
import type { KeyStore } from "./keys";
import { StreamConnection } from "./streams";
import type { Transport, Wire } from "./transport";

export type Unnumbered<T> = T extends { id: number } ? Omit<T, "id"> : never;
export type Request = Unnumbered<ClientMessage>;
export type Result = Record<string, unknown>;
/** "waiting" means that an administrator must approve this program first. */
export type Status = "connecting" | "waiting" | "online" | "offline";

export interface Approval {
  /** The administrator sees the same code, and can compare them. */
  code: string;
  /** True if the hub has no administrator yet. Call `setUp` with the code that it has printed. */
  canSetUp: boolean;
}

/** Who a program is, and what it wants to do. */
export interface Credentials {
  uid: string;
  name: string;
  keys: KeyStore;
  wants?: Wants | undefined;
}

/**
 * Something that shall hold for as long as the program runs, such as a shared object or a
 * subscription. It is sent again each time the connection comes back.
 */
export interface Declaration {
  /** The object or offer that the hub can withdraw. */
  subject?: string;
  build(): Request;
  /** Receives the messages of a subscription. */
  onMessage?(message: HubMessage): void;
  /** Called before each attempt, and when it has been accepted. */
  onStart?(): void;
  onResult?(result: Result): void;
  onOffline?(): void;
}

interface ActiveDeclaration extends Declaration {
  id: number;
  /** Waits for the first answer. Later errors are reported as warnings. */
  first: { resolve(result: Result): void; reject(error: Error): void } | null;
  /** The hub has refused it. It is tried again when the permissions change. */
  isRefused: boolean;
}

const RETRY_SHARE_MS = 2000;

export abstract class Client {
  /** Identifies this start of the program, so that others can tell if it has restarted. */
  readonly run = randomId();
  readonly #instance = randomId();
  readonly #transport: Transport;
  readonly #requests = new Map<number, { resolve(result: Result): void; reject(error: Error): void }>();
  readonly #declarations = new Set<ActiveDeclaration>();
  readonly #subscriptions = new Map<number, ActiveDeclaration>();
  readonly #statusListeners = new Set<(status: Status) => void>();
  #wire: Wire | null = null;
  #status: Status = "connecting";
  #lastId = 0;
  #attempts = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #isClosed = false;
  #helloAt = 0;
  #timeOffset = 0;
  #setReady!: () => void;
  #approval: Approval | null = null;
  #permissions: Permissions = EVERYTHING;
  readonly #credentials: Credentials;
  readonly streams = new StreamConnection(this);

  /** Resolves when the hub has let this program in for the first time. */
  readonly ready = new Promise<void>((resolve) => (this.#setReady = resolve));

  constructor(
    credentials: Credentials,
    transport: Transport,
    readonly onWarning: (text: string) => void,
  ) {
    this.#credentials = credentials;
    this.#transport = transport;
    credentials.keys.onChange?.(() => {
      if (this.#status === "waiting") this.#wire?.close(); // Connects again, now with the key.
    });
  }

  get uid(): string {
    return this.#credentials.uid;
  }

  get status(): Status {
    return this.#status;
  }

  /** Set while the status is "waiting". */
  get approval(): Approval | null {
    return this.#approval;
  }

  /** What this program may do. `onStatus` also tells when it changes. */
  get permissions(): Permissions {
    return this.#permissions;
  }

  /** Makes this program the first administrator, with the code that the hub has printed. */
  async setUp(code: string): Promise<void> {
    await this.#send({ op: "setup", code }, ++this.#lastId);
  }

  /** Calls `listener` when the status, the approval or the permissions change. */
  onStatus(listener: (status: Status) => void): () => void {
    this.#statusListeners.add(listener);
    return () => this.#statusListeners.delete(listener);
  }

  /** The time in milliseconds since 1970, according to the hub. */
  now(): number {
    return Math.round(Date.now() + this.#timeOffset);
  }

  close(): void {
    this.#isClosed = true;
    clearTimeout(this.#timer);
    this.#wire?.close();
  }

  /** Handles a request from the hub, and returns the answer. */
  protected abstract handle(message: HubMessage): Result | void | Promise<Result | void>;
  protected abstract onConnectionLost(): void;

  protected connect(): void {
    this.#wire = this.#transport({
      onOpen: () => {
        this.#helloAt = Date.now();
        const { uid, name, keys, wants } = this.#credentials;
        const key = keys.get();
        this.#wire?.send({
          op: "hello",
          protocol: PROTOCOL_VERSION,
          uid,
          name,
          instance: this.#instance,
          ...(key && { key }),
          ...(wants && { wants }),
        });
      },
      onMessage: (message) => this.#receive(message),
      onClose: () => this.#onClose(),
    });
  }

  /** For the connection for streams. */
  get wire(): Wire | null {
    return this.#status === "online" ? this.#wire : null;
  }

  /** A message that came on the connection for streams. */
  receiveStreamMessage(message: HubMessage): void {
    if (message.op !== "opened" && message.op !== "closed") return;
    this.#subscriptions.get(message.sub)?.onMessage?.(message);
  }

  send(message: ClientMessage): void {
    if (this.#status === "online") this.#wire?.send(message);
  }

  /**
   * Sends a request once. It is not repeated if the connection breaks, since doing something
   * twice can be harmful (DESIGN 8).
   */
  async request(message: Request): Promise<Result> {
    if (this.#status === "connecting" || this.#status === "waiting") await this.ready;
    return this.#request(message, ++this.#lastId);
  }

  async removeObject(id: string): Promise<void> {
    await this.request({ op: "remove", object: id });
  }

  /** Resolves with the first answer. `stop` ends it, and tells the hub if it is a subscription. */
  declare(declaration: Declaration): { result: Promise<Result>; stop: () => void; moveLast: () => void } {
    const active = declaration as ActiveDeclaration;
    active.id = 0;
    active.isRefused = false;
    const result = new Promise<Result>((resolve, reject) => (active.first = { resolve, reject }));
    this.#declarations.add(active);
    if (this.#status === "online") this.#start(active);
    return {
      result,
      stop: () => {
        if (!this.#declarations.delete(active)) return;
        if (this.#subscriptions.delete(active.id)) this.send({ op: "stop", sub: active.id });
      },
      // After a lost connection, everything is told again in this order.
      moveLast: () => void (this.#declarations.delete(active) && this.#declarations.add(active)),
    };
  }

  #request(message: Request, id: number): Promise<Result> {
    return this.#status === "online" ? this.#send(message, id) : Promise.reject(offline());
  }

  #send(message: Request, id: number): Promise<Result> {
    return new Promise((resolve, reject) => {
      if (!this.#wire) return reject(offline());
      this.#requests.set(id, { resolve, reject });
      this.#wire.send({ ...message, id } as ClientMessage);
    });
  }

  #start(declaration: ActiveDeclaration): void {
    const id = ++this.#lastId;
    declaration.id = id;
    declaration.isRefused = false;
    if (declaration.onMessage) this.#subscriptions.set(id, declaration);
    declaration.onStart?.();
    this.#request(declaration.build(), id).then(
      (result) => {
        if (declaration.id !== id || !this.#declarations.has(declaration)) return;
        declaration.onResult?.(result);
        declaration.first?.resolve(result);
        declaration.first = null;
      },
      (error: MixionError) => {
        // If the connection broke, it is sent again when the connection is back.
        if (declaration.id !== id || error.code === "offline") return;
        if (error.code === "awaiting_approval") {
          // Whoever waits for the result waits until it has been approved.
          declaration.isRefused = true;
          this.onWarning(error.message);
        } else if (declaration.first) {
          this.#declarations.delete(declaration);
          this.#subscriptions.delete(id);
          declaration.first.reject(error);
        } else if (error.code === "object_exists") {
          // The hub has not noticed yet that the previous connection is gone.
          setTimeout(() => {
            const isCurrent = declaration.id === id && this.#declarations.has(declaration);
            if (isCurrent && this.#status === "online") this.#start(declaration);
          }, RETRY_SHARE_MS);
        } else {
          declaration.isRefused = true;
          this.onWarning(error.message);
        }
      },
    );
  }

  #receive(message: HubMessage): void {
    switch (message.op) {
      case "hello":
        this.#permissions = message.permissions;
        return this.#onHello(message.time);
      case "waiting":
        this.#approval = { code: message.code, canSetUp: message.canSetUp };
        this.onWarning(`Waiting for approval. The code is ${message.code}`);
        return this.#setStatus("waiting");
      case "key":
        return this.#credentials.keys.set(message.key);
      case "permissions":
        this.#permissions = message.permissions;
        this.#setStatus(this.#status);
        for (const item of [...this.#declarations]) if (item.isRefused) this.#start(item);
        return;
      case "withdrawn":
        return this.#onWithdrawn(message.object ?? `offer ${message.offer}`);
    }

    if (message.op === "result" || message.op === "error") {
      const request = this.#requests.get(message.id ?? 0);
      if (!request) {
        if (message.op === "error") this.onWarning(message.message);
        return;
      }
      this.#requests.delete(message.id!);
      if (message.op === "result") return request.resolve(message);
      return request.reject(remoteError(message.code, message.message, message.problems));
    }
    if ("sub" in message && message.op !== "stop") {
      this.#subscriptions.get(message.sub)?.onMessage!(message);
      return;
    }

    const id = "id" in message ? message.id : undefined;
    const reply = (result: Result | void) => {
      if (result && id !== undefined) this.send({ ...result, op: "result", id });
    };
    const fail = (error: unknown) => {
      const code = error instanceof MixionError ? error.code : "failed";
      const text = error instanceof Error ? error.message : String(error);
      this.send({ op: "error", ...(id !== undefined && { id }), code, message: text });
    };
    try {
      const result = this.handle(message);
      if (result instanceof Promise) result.then(reply).catch(fail);
      else reply(result);
    } catch (error) {
      fail(error);
    }
  }

  #onWithdrawn(subject: string): void {
    for (const declaration of this.#declarations) {
      if (declaration.subject !== subject) continue;
      declaration.isRefused = true;
      declaration.onOffline?.();
    }
    this.onWarning(`An administrator has withdrawn the permission to share: ${subject}`);
  }

  #onHello(hubTime: number): void {
    const now = Date.now();
    // Assume that the hub read its clock halfway between question and answer. In the same
    // process, or on the same machine, this gives nearly zero.
    const offset = hubTime - (this.#helloAt + now) / 2;
    this.#timeOffset = Math.abs(offset) < 5 ? 0 : offset;
    this.#attempts = 0;
    this.#approval = null;
    this.#setStatus("online");
    this.streams.restart();
    for (const declaration of [...this.#declarations]) this.#start(declaration);
    this.#setReady();
  }

  #onClose(): void {
    this.#wire = null;
    this.streams.stop();
    const wasOnline = this.#status === "online";
    if (wasOnline) this.#setStatus("offline");
    this.#approval = null;
    if (this.#status === "waiting") this.#setStatus("connecting");
    this.#subscriptions.clear();
    for (const { reject } of this.#requests.values()) reject(offline());
    this.#requests.clear();
    if (wasOnline) {
      for (const declaration of this.#declarations) declaration.onOffline?.();
      this.onConnectionLost();
    }
    if (this.#isClosed) return;
    // Waits longer after each attempt, and a random part so that not all clients come at once.
    const delay = Math.min(10_000, 250 * 2 ** this.#attempts++);
    this.#timer = setTimeout(() => this.connect(), delay * (0.75 + Math.random() / 2));
  }

  #setStatus(status: Status): void {
    this.#status = status;
    for (const listener of this.#statusListeners) listener(status);
  }
}

function offline(): MixionError {
  return new MixionError("offline", "There is no connection to the hub");
}

/** The hub has already put the problems into the message. */
function remoteError(code: ErrorCode, message: string, problems?: MixionError["problems"]): MixionError {
  const error = new MixionError(code, message);
  return problems ? Object.assign(error, { problems }) : error;
}
