// The hub on the network: a broker behind a WebSocket server.

import { Broker, MixionError, type Session } from "@mixion/core";
import type { ServerWebSocket } from "bun";
import { HUB_UID, Self } from "./self";
import { Store } from "./store";

// There is no approval yet, so only programs on this machine may connect (PLAN, step 3).
const HOSTNAME = "127.0.0.1";
const LOCAL_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Above this, values are held back and combined until the client has caught up. */
const CONGESTED_BYTES = 256 * 1024;
/** Above this, the client is disconnected, since events may not be skipped. */
const TOO_SLOW_BYTES = 16 * 1024 * 1024;
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;

export interface HubServerOptions {
  /** 0 picks a free port. */
  port?: number;
  /** The SQLite file. Without it, links are forgotten when the hub stops. */
  file?: string;
  /** Larger messages are refused with `value_too_large`. */
  maxValueBytes?: number;
  removeAfterMs?: number;
}

export interface HubServer {
  readonly url: string;
  readonly port: number;
  stop(): Promise<void>;
}

type Socket = ServerWebSocket<{ session: Session | null }>;

export function startHub(options: HubServerOptions = {}): HubServer {
  const { port = 7420, maxValueBytes = 1024 * 1024 } = options;
  const store = new Store(options.file);
  const traffic = { received: 0, sent: 0 };
  let self: Self | null = null;
  const earlyWarnings: string[] = [];

  let isSaving = false;
  const save = () => {
    isSaving = false;
    store.save(broker.snapshot());
  };
  const broker = new Broker({
    stored: store.load(),
    maxHz: 100,
    ...(options.removeAfterMs !== undefined && { removeAfterMs: options.removeAfterMs }),
    onWarning: (text) => (self ? self.warn(text) : earlyWarnings.push(text)),
    onStoredChange: () => {
      // Several changes often come together.
      if (!isSaving) setTimeout(() => isSaving && save(), 10);
      isSaving = true;
    },
  });
  self = new Self(broker, traffic);
  for (const text of earlyWarnings) self.warn(text);

  const server = Bun.serve({
    hostname: HOSTNAME,
    port,
    fetch(request, server) {
      const problem = refuseConnection(request);
      if (problem) return new Response(problem, { status: 403 });
      if (server.upgrade(request, { data: { session: null } })) return;
      return new Response("This is a MiXion hub. Programs connect to it with WebSocket.\n");
    },
    websocket: {
      data: {} as { session: Session | null },
      maxPayloadLength: MAX_MESSAGE_BYTES,
      backpressureLimit: TOO_SLOW_BYTES * 2,
      idleTimeout: 30, // seconds; Bun sends pings, so this finds connections that are dead
      sendPings: true,
      open(socket: Socket) {
        socket.data.session = broker.connect({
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
      },
      message(socket: Socket, data) {
        traffic.received++;
        const session = socket.data.session!;
        let message: { op?: string; id?: number; uid?: string };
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
        if (message?.op === "hello" && message.uid === HUB_UID) {
          return void socket.close(1008, `The uid "${HUB_UID}" is reserved`);
        }
        session.receive(message);
      },
      drain: (socket: Socket) => socket.data.session?.drain(),
      close: (socket: Socket) => socket.data.session?.close(),
    },
  });

  return {
    url: `ws://${HOSTNAME}:${server.port}`,
    port: server.port!,
    async stop() {
      if (isSaving) save();
      self?.close();
      broker.close();
      await server.stop(true);
      store.close();
    },
  };
}

/**
 * Any web page can open a WebSocket to this machine, so the page must also come from here.
 * The check of the host stops pages that make their own name point to this machine.
 */
function refuseConnection(request: Request): string | null {
  const hostOf = (url: string) => {
    try {
      return new URL(url).hostname;
    } catch {
      return "";
    }
  };
  const origin = request.headers.get("origin");
  if (origin !== null && !LOCAL_NAMES.has(hostOf(origin))) {
    return `Pages from ${origin} may not use this hub`;
  }
  const host = request.headers.get("host") ?? "";
  return LOCAL_NAMES.has(hostOf(`http://${host}`)) ? null : `The host ${host} is not this machine`;
}
