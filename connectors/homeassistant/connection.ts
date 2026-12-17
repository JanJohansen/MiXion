// One connection to the WebSocket API of Home Assistant.
// https://developers.home-assistant.io/docs/api/websocket

import { isPlainObject } from "@mixion/core";

/** The token or this machine is not accepted. Trying again can get its address blocked. */
export class Refused extends Error {}

export interface ConnectionOptions {
  url: string;
  token: string;
  /** How long to wait for an answer. */
  timeoutMs?: number;
  pingMs?: number;
}

type Message = Record<string, any>;
interface Waiting {
  resolve(result: any): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

/** Devices can take a while, since the answer comes when the command has been carried out. */
const TIMEOUT_MS = 30_000;
const PING_MS = 30_000;

/** What people write, such as "192.168.1.10", as the address of the API. */
export function apiAddress(text: string): string {
  const written = text.trim();
  const full = /^[a-z]+:\/\//i.test(written) ? written : `http://${written}`;
  let url: URL;
  try {
    url = new URL(full);
  } catch {
    throw new Error(`"${written}" is not an address`);
  }
  const isSecure = ["https:", "wss:"].includes(url.protocol);
  if (!isSecure && !["http:", "ws:"].includes(url.protocol)) throw new Error("The address must begin with http:// or https://");
  // Nobody runs Home Assistant on port 80 without saying so.
  const hasPort = /^[a-z]+:\/\/[^/]*:\d+(\/|$)/i.test(full);
  const port = url.port || (isSecure || hasPort ? "" : "8123");
  const path = url.pathname.replace(/\/(api(\/websocket)?\/?)?$/, "");
  return `${isSecure ? "wss" : "ws"}://${url.hostname}${port && `:${port}`}${path}/api/websocket`;
}

/** Where pictures are, which do not come through the connection. */
export const httpAddress = (text: string) => apiAddress(text).replace(/^ws/, "http").replace(/\/websocket$/, "");

export class Connection {
  readonly version: string;
  /** Resolves with the reason when the connection is gone. */
  readonly closed: Promise<string>;
  readonly #socket: WebSocket;
  readonly #options: ConnectionOptions;
  readonly #waiting = new Map<number, Waiting>();
  readonly #listeners = new Map<number, (event: any) => void>();
  readonly #pingTimer: ReturnType<typeof setInterval>;
  #lastId = 0;
  #reason = "The connection was lost";

  static async open(options: ConnectionOptions): Promise<Connection> {
    const socket = new WebSocket(apiAddress(options.url));
    const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
    return await new Promise((resolve, reject) => {
      const fail = (error: Error) => {
        clearTimeout(timer);
        socket.onmessage = socket.onclose = socket.onerror = null;
        socket.close();
        reject(error);
      };
      const timer = setTimeout(() => fail(new Error("Home Assistant does not answer")), timeoutMs);
      socket.onclose = socket.onerror = () => fail(new Error("Home Assistant cannot be reached at this address"));
      socket.onmessage = ({ data }) => {
        const message = parse(data);
        if (message.type === "auth_required") {
          // A token that was pasted often has a line break at the end.
          socket.send(JSON.stringify({ type: "auth", access_token: options.token.trim() }));
        } else if (message.type === "auth_invalid") {
          fail(new Refused(`Home Assistant does not accept the access token: ${message.message}`));
        } else if (message.type === "auth_ok") {
          clearTimeout(timer);
          resolve(new Connection(socket, String(message.ha_version ?? ""), options));
        }
      };
    });
  }

  private constructor(socket: WebSocket, version: string, options: ConnectionOptions) {
    this.#socket = socket;
    this.version = version;
    this.#options = options;
    this.closed = new Promise((resolve) => {
      socket.onerror = null;
      socket.onclose = () => {
        clearInterval(this.#pingTimer);
        for (const { reject, timer } of this.#waiting.values()) {
          clearTimeout(timer);
          reject(new Error(this.#reason));
        }
        this.#waiting.clear();
        this.#listeners.clear();
        resolve(this.#reason);
      };
    });
    socket.onmessage = ({ data }) => this.#receive(parse(data));
    // A connection can be gone without anybody being told.
    const pingMs = options.pingMs ?? PING_MS;
    this.#pingTimer = setInterval(() => {
      this.#request({ type: "ping" }, pingMs / 2).catch(() => this.close("Home Assistant does not answer any more"));
    }, pingMs);
  }

  request<T = unknown>(type: string, fields: Message = {}): Promise<T> {
    return this.#request({ ...fields, type }, this.#options.timeoutMs ?? TIMEOUT_MS) as Promise<T>;
  }

  /** `listener` gets events until the connection is closed. */
  async subscribe(type: string, fields: Message, listener: (event: any) => void): Promise<void> {
    await this.#request({ ...fields, type }, this.#options.timeoutMs ?? TIMEOUT_MS, listener);
  }

  close(reason = "The connection was closed"): void {
    this.#reason = reason;
    this.#socket.close();
    // Without a network, the other side never says that it has closed too.
    this.#socket.onclose?.(new CloseEvent("close"));
    this.#socket.onclose = null;
  }

  #request(message: Message, timeoutMs: number, listener?: (event: any) => void): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (this.#socket.readyState !== WebSocket.OPEN) return reject(new Error(this.#reason));
      const id = ++this.#lastId;
      const timer = setTimeout(() => {
        this.#waiting.delete(id);
        reject(new Error("Home Assistant did not answer in time"));
      }, timeoutMs);
      this.#waiting.set(id, { resolve, reject, timer });
      // Before the answer, since the first event can come in the same moment.
      if (listener) this.#listeners.set(id, listener);
      this.#socket.send(JSON.stringify({ ...message, id }));
    });
  }

  #receive(message: Message): void {
    if (message.type === "event") return this.#listeners.get(message.id)?.(message.event);
    const waiting = this.#waiting.get(message.id);
    if (!waiting) return;
    this.#waiting.delete(message.id);
    clearTimeout(waiting.timer);
    if (message.type === "result" && message.success === false) {
      waiting.reject(new Error(message.error?.message || message.error?.code || "Home Assistant refused it"));
    } else {
      waiting.resolve(message.result);
    }
  }
}

function parse(data: unknown): Message {
  try {
    const message = JSON.parse(String(data));
    return isPlainObject(message) ? message : {};
  } catch {
    return {};
  }
}
