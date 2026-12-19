// Somebody who has asked this program for something, and for whom it may do things (DESIGN 12.3).

import type { Action, Descriptor, Identity, Json } from "@mixion/core";
import type { Client } from "./client";

export class Asker {
  #isKept = false;

  constructor(
    readonly client: Client,
    readonly pass: string,
    readonly by: Identity,
  ) {}

  /** What a message to the hub needs, to be for them. */
  get behalf(): { pass: string } {
    return { pass: this.pass };
  }

  get isKept(): boolean {
    return this.#isKept;
  }

  /** Must be called before the call has been answered. Something can then be done for them until `end`. */
  keep(): this {
    this.#isKept = true;
    return this;
  }

  end(): void {
    this.client.send({ op: "pass.end", pass: this.pass });
  }

  /** Those of the objects with which they may do this. */
  async may(action: Action, objects: readonly string[]): Promise<Set<string>> {
    if (objects.length === 0) return new Set();
    const found = await this.client.request({ op: "may", action, objects: [...objects], ...this.behalf });
    return new Set(found.objects as string[]);
  }

  /** Asks somebody who offers the type to create an object, and returns its id. */
  async create(type: string, options: { key?: string; name?: string; ins?: Record<string, Json> } = {}): Promise<string> {
    const { object } = await this.client.request({ op: "create", type, ...options, ...this.behalf });
    return (object as Descriptor).id;
  }
}
