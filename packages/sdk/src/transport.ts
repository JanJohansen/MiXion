// How messages get to the broker and back: over a WebSocket, or straight to a broker in the
// same page or process.

import type { Broker, ClientMessage, HubMessage } from "@mixion/core";

declare function queueMicrotask(run: () => void): void;

export interface TransportHandlers {
  onOpen(): void;
  onMessage(message: HubMessage): void;
  onClose(): void;
}

export interface Wire {
  send(message: ClientMessage): void;
  close(): void;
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
    const later = <T>(deliver: (message: T) => void) => {
      let queue: T[] = [];
      return (message: T) => {
        if (queue.push(message) > 1) return;
        queueMicrotask(() => {
          const messages = queue;
          queue = [];
          for (const item of messages) if (isOpen) deliver(item);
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
    return { send: later((message: ClientMessage) => session.receive(message)), close };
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
    };
  };
}
