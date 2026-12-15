// How messages get to the broker and back: over a WebSocket, or straight to a broker in the
// same page or process.

import type { Broker, ClientMessage, HubMessage, StreamSink } from "@mixion/core";

declare function queueMicrotask(run: () => void): void;

export interface TransportHandlers {
  onOpen(): void;
  onMessage(message: HubMessage): void;
  onClose(): void;
}

export interface StreamHandlers {
  onOpen(): void;
  onMessage(message: HubMessage): void;
  onFrame(frame: Uint8Array): void;
  onClose(): void;
}

/** The second connection, which only has streams (DESIGN 13.1). */
export interface StreamWire extends StreamSink {
  close(): void;
}

export interface Wire {
  send(message: ClientMessage): void;
  close(): void;
  /** The ticket proves that both connections are from the same program. */
  openStreams(handlers: StreamHandlers, getTicket: () => Promise<string>): StreamWire;
}

/** Opens one connection. The hub client calls it again to reconnect. */
export type Transport = (handlers: TransportHandlers) => Wire;

/**
 * Values are passed by reference, so receivers must not modify them. Messages are delivered
 * after the current code has finished, which gives the same order of events as a network.
 */
export function localTransport(broker: Broker): Transport {
  return ({ onOpen, onMessage, onClose }) => {
    let isOpen = true;
    const later = <T>(deliver: (message: T) => void, isStillOpen = () => isOpen) => {
      let queue: T[] = [];
      return (message: T) => {
        if (queue.push(message) > 1) return;
        queueMicrotask(() => {
          const messages = queue;
          queue = [];
          for (const item of messages) if (isStillOpen()) deliver(item);
        });
      };
    };
    const close = () => {
      if (!isOpen) return;
      isOpen = false;
      session.close();
      onClose();
    };
    const session = broker.connect({ send: later(onMessage), close, isTrusted: true });
    queueMicrotask(() => isOpen && onOpen());
    return {
      send: later((message: ClientMessage) => session.receive(message)),
      close,
      openStreams(streams) {
        let isAttached = true;
        const isStillOpen = () => isOpen && isAttached;
        const detach = session.attachStreams({
          send: later<Uint8Array | object>(
            (data) => (data instanceof Uint8Array ? streams.onFrame(data) : streams.onMessage(data as HubMessage)),
            isStillOpen,
          ),
          waiting: () => 0,
        });
        queueMicrotask(() => isStillOpen() && streams.onOpen());
        return {
          send: later((data: Uint8Array | object) => session.receiveStream(data), isStillOpen),
          waiting: () => 0,
          close() {
            if (!isAttached) return;
            isAttached = false;
            detach();
            streams.onClose();
          },
        };
      },
    };
  };
}

export function webSocketTransport(url: string): Transport {
  return ({ onOpen, onMessage, onClose }) => {
    const socket = new WebSocket(url);
    let isClosed = false;
    const close = () => {
      if (isClosed) return;
      isClosed = true;
      socket.close();
      onClose();
    };
    socket.onopen = onOpen;
    socket.onmessage = ({ data }) => {
      if (!isClosed) onMessage(JSON.parse(String(data)));
    };
    socket.onclose = close;
    socket.onerror = close;
    return {
      send: (message) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
      },
      close,
      openStreams: (handlers, getTicket) => openStreamSocket(url, handlers, getTicket),
    };
  };
}

function openStreamSocket(url: string, handlers: StreamHandlers, getTicket: () => Promise<string>): StreamWire {
  const socket = new WebSocket(url);
  socket.binaryType = "arraybuffer";
  let isClosed = false;
  const close = () => {
    if (isClosed) return;
    isClosed = true;
    socket.close();
    handlers.onClose();
  };
  const send = (data: Uint8Array | object) => {
    if (socket.readyState !== WebSocket.OPEN) return;
    socket.send(data instanceof Uint8Array ? (data as Uint8Array<ArrayBuffer>) : JSON.stringify(data));
  };
  // A ticket can be used only once and not for long, so it is asked for when the connection is there.
  socket.onopen = () => getTicket().then((ticket) => send({ op: "streams", ticket }), close);
  socket.onmessage = ({ data }) => {
    if (isClosed) return;
    if (typeof data !== "string") return handlers.onFrame(new Uint8Array(data as ArrayBuffer));
    const message = JSON.parse(data) as HubMessage;
    if (message.op === "streams") handlers.onOpen();
    else handlers.onMessage(message);
  };
  socket.onclose = close;
  socket.onerror = close;
  return { send, waiting: () => socket.bufferedAmount, close };
}
