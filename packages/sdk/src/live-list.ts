// A list that the hub keeps up to date, such as the objects of a certain type.

import { type Found, type HubMessage, isEqual } from "@mixion/core";
import type { Client, Request } from "./client";

/** How long to wait for something to come back after a reconnect, before it counts as gone. */
const GRACE_MS = 10_000;

export interface LiveListHandlers<T> {
  onAdded?(item: T): void;
  onChanged?(item: T): void;
  onRemoved?(item: T): void;
}

export class LiveList<T extends object> {
  readonly items = new Map<string, T>();
  readonly #handlers: LiveListHandlers<T>;
  readonly #read: (found: Found) => T;
  readonly #whenOffline: ((item: T) => T) | undefined;
  #seen = new Set<string>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  readonly #stop: () => void;
  /** Resolves when everything that exists now has been reported. */
  readonly ready: Promise<void>;

  constructor(
    client: Client,
    request: Request,
    read: (found: Found) => T,
    handlers: LiveListHandlers<T>,
    whenOffline?: (item: T) => T,
  ) {
    this.#handlers = handlers;
    this.#read = read;
    this.#whenOffline = whenOffline;
    const { result, stop } = client.declare({
      build: () => request,
      onStart: () => {
        this.#seen = new Set();
        clearTimeout(this.#timer);
      },
      onMessage: (message) => this.#receive(message),
      onResult: () => {
        // Others may still be on their way back, for example if the hub has restarted.
        if ([...this.items.keys()].every((id) => this.#seen.has(id))) return;
        this.#timer = setTimeout(() => this.#removeUnseen(), GRACE_MS);
      },
      onOffline: () => this.#goOffline(),
    });
    this.#stop = stop;
    this.ready = result.then(() => {});
    this.ready.catch(() => {}); // Reported to whoever waits for it.
  }

  stop(): void {
    clearTimeout(this.#timer);
    this.#stop();
  }

  #receive(message: HubMessage): void {
    if (message.op !== "added" && message.op !== "changed" && message.op !== "removed") return;
    const item = this.#read(message);
    const { id } = item as { id: string };
    if (message.op === "removed") return this.#remove(id);
    this.#seen.add(id);
    this.#update(id, item);
  }

  #update(id: string, item: T): void {
    const existing = this.items.get(id);
    if (existing && isEqual(existing, item)) return;
    this.items.set(id, item);
    if (existing) this.#handlers.onChanged?.(item);
    else this.#handlers.onAdded?.(item);
  }

  #remove(id: string): void {
    const item = this.items.get(id);
    if (!item) return;
    this.items.delete(id);
    this.#handlers.onRemoved?.(item);
  }

  #removeUnseen(): void {
    for (const id of [...this.items.keys()]) if (!this.#seen.has(id)) this.#remove(id);
  }

  #goOffline(): void {
    clearTimeout(this.#timer);
    if (!this.#whenOffline) return;
    for (const [id, item] of [...this.items]) this.#update(id, this.#whenOffline(item));
  }
}
