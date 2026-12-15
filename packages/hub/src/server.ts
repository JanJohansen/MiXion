// The hub on the network: a broker behind a WebSocket server.

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Broker, MAX_FRAME_BYTES, MixionError, type Session } from "@mixion/core";
import type { ServerWebSocket } from "bun";
import { announce } from "./announce";
import { Devices, HUB_UID, type TrustedDevice } from "./devices";
import { Self } from "./self";
import { Store } from "./store";

const LOCALHOST = "127.0.0.1";
const LOCAL_NAMES = ["localhost", LOCALHOST, "[::1]"];

/** Above this, values are held back and combined until the client has caught up. */
const CONGESTED_BYTES = 256 * 1024;
/** Above this, the client is disconnected, since events may not be skipped. */
const TOO_SLOW_BYTES = 16 * 1024 * 1024;
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;
/** For the values of one persistent object. */
const MAX_STORED_BYTES = 4 * 1024 * 1024;
const SAVE_VALUES_MS = 1000;
/** Before it is approved, a client has little to say. */
const MAX_HELLO_BYTES = 16 * 1024;
const HELLO_MS = 10_000;
/** How long a ticket for a connection for streams can be used. */
const TICKET_MS = 10_000;

/** Makes the hub reachable from other machines, always encrypted (DESIGN 12.6). */
export interface NetworkOptions {
  /** The name in the certificate, such as "hub.home.example.com". */
  hostname: string;
  /** 0 picks a free port. */
  port: number;
  /** Files in PEM format. They are read again when they have been renewed. */
  certFile: string;
  keyFile: string;
  /** Announce the hub with mDNS. */
  announce?: boolean;
  /** How often to see if the certificate has been renewed. */
  checkMs?: number;
}

export interface HubServerOptions {
  /** For programs on this machine. 0 picks a free port. */
  port?: number;
  network?: NetworkOptions;
  /** The SQLite file. Without it, links and devices are forgotten when the hub stops. */
  file?: string;
  trusted?: TrustedDevice[];
  /** Give a setup code, even if there is an administrator already. */
  setup?: boolean;
  onSetupCode?: (code: string) => void;
  /** Let everybody do everything, without approval. Only for tests, and only on this machine. */
  isOpen?: boolean;
  /** Larger messages are refused with `value_too_large`. */
  maxValueBytes?: number;
  removeAfterMs?: number;
}

export interface HubServer {
  readonly url: string;
  readonly port: number;
  /** The address for other machines. */
  readonly networkUrl: string | null;
  /** For the first administrator. Null if there is one. */
  readonly setupCode: string | null;
  stop(): Promise<void>;
}

type SocketData = {
  session: Session | null;
  address: string;
  timer?: ReturnType<typeof setTimeout>;
  /** Set if this is the second connection of `owner`, which only has streams. */
  streams?: { owner: Session; detach: () => void };
};
type Socket = ServerWebSocket<SocketData>;

export function startHub(options: HubServerOptions = {}): HubServer {
  const { port = 7420, maxValueBytes = 1024 * 1024, isOpen = false, network } = options;
  if (isOpen && network) throw new Error("A hub without approval must not be on the network");
  const store = new Store(options.file);
  const traffic = { received: 0, sent: 0 };
  let self: Self | null = null;
  const earlyWarnings: string[] = [];

  let isSaving = false;
  /** When the hub stops, its clients are disconnected, and that is not worth saving. */
  let isStopping = false;
  const save = () => {
    isSaving = false;
    store.save(broker.snapshot());
  };
  /** Persistent objects whose values have changed since they were last saved. */
  const changed = new Set<string>();
  const tooLarge = new Set<string>();
  let valuesTimer: ReturnType<typeof setTimeout> | undefined;
  const saveValues = () => {
    clearTimeout(valuesTimer);
    valuesTimer = undefined;
    const changes = new Map<string, string | null>();
    for (const object of changed) {
      const values = broker.storedValues(object);
      const data = values ? JSON.stringify(values) : null;
      if (data && data.length > MAX_STORED_BYTES) {
        if (!tooLarge.has(object)) self?.warn(`Changes to ${object} are not saved, since it is too large`);
        tooLarge.add(object);
        continue;
      }
      tooLarge.delete(object);
      changes.set(object, data);
    }
    changed.clear();
    if (changes.size > 0) store.saveValues(changes);
  };
  const devices = isOpen ? null : new Devices({ ...options, store });
  const broker = new Broker({
    stored: store.load(),
    maxHz: 100,
    ...(devices && { gate: devices }),
    ...(options.removeAfterMs !== undefined && { removeAfterMs: options.removeAfterMs }),
    onAudit: (entry) => self?.audit(entry),
    onWarning: (text) => (self ? self.warn(text) : earlyWarnings.push(text)),
    onStoredChange: () => {
      if (isStopping) return;
      // Several changes often come together.
      if (!isSaving) setTimeout(() => isSaving && save(), 10);
      isSaving = true;
    },
    onValuesChange: (object) => {
      changed.add(object);
      valuesTimer ??= setTimeout(saveValues, SAVE_VALUES_MS);
    },
  });
  if (devices) devices.broker = broker;
  self = new Self(broker, traffic, devices);
  for (const text of earlyWarnings) self.warn(text);

  /** Proves that the second connection is from the same program as the first. */
  const tickets = new Map<string, Session>();
  const makeTicket = (session: Session) => {
    const ticket = randomBytes(24).toString("base64url");
    tickets.set(ticket, session);
    setTimeout(() => tickets.delete(ticket), TICKET_MS).unref();
    return ticket;
  };
  /** The connection is not a client of its own after this. */
  const openStreams = (socket: Socket, ticket: unknown) => {
    const owner = tickets.get(String(ticket));
    tickets.delete(String(ticket));
    if (!owner) return void socket.close(1008, "the ticket is not valid");
    clearTimeout(socket.data.timer);
    socket.data.session = null;
    const detach = owner.attachStreams({
      send: (data) => {
        traffic.sent++;
        socket.send(data instanceof Uint8Array ? data : JSON.stringify(data));
      },
      waiting: () => socket.getBufferedAmount(),
    });
    streamSockets.set(owner, socket);
    socket.data.streams = { owner, detach };
    socket.send(JSON.stringify({ op: "streams" }));
  };
  const streamSockets = new Map<Session, Socket>();
  const onStreamMessage = ({ owner }: NonNullable<SocketData["streams"]>, data: string | Buffer) => {
    if (data.length > MAX_FRAME_BYTES) return void self?.warn(`A frame from ${owner.uid} was too large`);
    if (typeof data !== "string") return owner.receiveStream(data);
    try {
      owner.receiveStream(JSON.parse(data) ?? {});
    } catch {
      self?.warn(`${owner.uid} sent something that is not JSON`);
    }
  };

  const websocket = {
    data: {} as SocketData,
    maxPayloadLength: MAX_MESSAGE_BYTES,
    backpressureLimit: TOO_SLOW_BYTES * 2,
    idleTimeout: 30, // seconds; Bun sends pings, so this finds connections that are dead
    sendPings: true,
    open(socket: Socket) {
      socket.data.session = broker.connect({
        address: socket.data.address,
        send: (message) => {
          traffic.sent++;
          socket.send(JSON.stringify(message));
          if (socket.getBufferedAmount() <= TOO_SLOW_BYTES) return;
          self?.warn(`${socket.data.session?.uid} was disconnected, since it was too slow`);
          socket.terminate();
        },
        isCongested: () => socket.getBufferedAmount() > CONGESTED_BYTES,
        close: () => socket.close(),
      });
      socket.data.timer = setTimeout(() => {
        if (!socket.data.session?.uid) socket.close(1008, "no hello");
      }, HELLO_MS);
    },
    message(socket: Socket, data: string | Buffer) {
      traffic.received++;
      if (socket.data.streams) return onStreamMessage(socket.data.streams, data);
      const session = socket.data.session!;
      if (!session.isAdmitted && data.length > MAX_HELLO_BYTES) {
        return void socket.close(1009, "too large before approval");
      }
      let message: { op?: string; id?: number; uid?: string; ticket?: unknown };
      try {
        message = JSON.parse(String(data));
      } catch {
        return void socket.close(1007, "not JSON");
      }
      if (data.length > maxValueBytes) {
        const { code, message: text } = new MixionError(
          "value_too_large",
          `The ${message?.op} message is ${data.length} bytes, and the limit is ${maxValueBytes}`,
        );
        const id = message?.id;
        return void socket.send(JSON.stringify({ op: "error", id, code, message: text }));
      }
      if (message?.op === "streams") {
        if (session.isAdmitted) {
          return void socket.send(JSON.stringify({ op: "result", id: message.id, ticket: makeTicket(session) }));
        }
        if (!session.uid) return openStreams(socket, message.ticket);
      }
      if (message?.op === "hello" && message.uid === HUB_UID) {
        return void socket.close(1008, `The uid "${HUB_UID}" is reserved`);
      }
      session.receive(message);
    },
    drain: (socket: Socket) => socket.data.session?.drain(),
    close: (socket: Socket) => {
      clearTimeout(socket.data.timer);
      const { session, streams } = socket.data;
      if (streams) {
        if (streamSockets.get(streams.owner) === socket) streamSockets.delete(streams.owner);
        return streams.detach();
      }
      if (!session) return;
      session.close();
      streamSockets.get(session)?.close();
    },
  };

  /** `names` are those that the hub has on this connection. */
  const listen = (hostname: string, port: number, names: string[], tls?: { cert: string; key: string }) =>
    Bun.serve({
      hostname,
      port,
      ...(tls && { tls }),
      fetch(request, server) {
        const problem = refuseConnection(request, names);
        if (problem) return new Response(problem, { status: 403 });
        const address = server.requestIP(request)?.address ?? "";
        if (server.upgrade(request, { data: { session: null, address } })) return;
        return new Response("This is a MiXion hub. Programs connect to it with WebSocket.\n");
      },
      websocket,
    });

  let local: Bun.Server<SocketData> | null = null;
  let outside: ReturnType<typeof openNetwork> | null = null;
  const stop = async () => {
    if (isSaving) save();
    saveValues();
    isStopping = true;
    self?.close();
    broker.close();
    await Promise.all([local?.stop(true), outside?.stop()]);
    store.close();
  };
  try {
    local = listen(LOCALHOST, port, LOCAL_NAMES);
    if (network) outside = openNetwork(network, listen, (text) => self?.warn(text));
  } catch (error) {
    void stop();
    throw error;
  }

  return {
    url: `ws://${LOCALHOST}:${local.port}`,
    port: local.port!,
    networkUrl: outside && `wss://${network!.hostname}:${outside.port}`,
    get setupCode() {
      return devices?.setupCode ?? null;
    },
    stop,
  };
}

type Listen = (
  hostname: string,
  port: number,
  names: string[],
  tls: { cert: string; key: string },
) => Bun.Server<SocketData>;

function openNetwork(options: NetworkOptions, listen: Listen, warn: (text: string) => void) {
  const { hostname, certFile, keyFile, checkMs = 60 * 60 * 1000 } = options;
  const read = () => ({ cert: readFileSync(certFile, "utf8"), key: readFileSync(keyFile, "utf8") });
  const open = (port: number) => listen("0.0.0.0", port, [hostname], tls);
  let tls = read();
  let server = open(options.port);
  const port = server.port!;
  const announcement = options.announce ? announce({ hostname, port, onWarning: warn }) : null;

  // A renewed certificate needs a new server. The clients reconnect by themselves.
  const timer = setInterval(async () => {
    try {
      const now = read();
      if (now.cert === tls.cert && now.key === tls.key) return;
      const before = tls;
      await server.stop(true);
      tls = now;
      try {
        server = open(port);
      } catch (error) {
        tls = before;
        server = open(port);
        throw error;
      }
    } catch (error) {
      warn(`The renewed certificate is not used: ${(error as Error).message}`);
    }
  }, checkMs);

  return {
    port,
    async stop() {
      clearInterval(timer);
      await announcement?.stop();
      await server.stop(true);
    },
  };
}

/**
 * Any web page can open a WebSocket to the hub, so the page must come from the same machine as
 * the hub. The check of the host stops pages that make their own name point to this machine.
 */
export function refuseConnection(request: Request, names: string[]): string | null {
  const hostOf = (url: string) => {
    try {
      return new URL(url).hostname;
    } catch {
      return "";
    }
  };
  const origin = request.headers.get("origin");
  if (origin !== null && !names.includes(hostOf(origin))) {
    return `Pages from ${origin} may not use this hub`;
  }
  const host = request.headers.get("host") ?? "";
  return names.includes(hostOf(`http://${host}`)) ? null : `The hub is not known as ${host}`;
}
