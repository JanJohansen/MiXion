// Those for whom this program may do things (DESIGN 12.3).

import type { Action, Descriptor, Identity, Json, OnBehalf } from "@mixion/core";
import type { Client } from "./client";

/** Something is done for somebody else, with their permissions. */
export abstract class Behalf {
  constructor(readonly client: Client) {}

  /** What a message to the hub needs, to be for them. */
  abstract get behalf(): OnBehalf;

  /** Those of the objects with which they may do this. For `create`, these are types. */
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

/** Somebody who has asked this program for something. */
export class Asker extends Behalf {
  #isKept = false;

  constructor(
    client: Client,
    readonly pass: string,
    readonly by: Identity,
    /** The agent that does it for them. An administrator can have given it permissions of its own. */
    readonly agent = "",
  ) {
    super(client);
  }

  get behalf(): OnBehalf {
    return { pass: this.pass, ...(this.agent && { agent: this.agent }) };
  }

  get isKept(): boolean {
    return this.#isKept;
  }

  /** The same one, who has asked this agent. Keep and end the first one. */
  through(agent: string): Asker {
    return new Asker(this.client, this.pass, this.by, agent);
  }

  /** Must be called before the call has been answered. Something can then be done for them until `end`. */
  keep(): this {
    this.#isKept = true;
    return this;
  }

  end(): void {
    this.client.send({ op: "pass.end", pass: this.pass });
  }

  /** Lets an object of this program go on doing things for them, also when they do not ask any more. */
  async giveMandate(object: string): Promise<Mandate> {
    const { pass, agent } = this;
    await this.client.request({ op: "mandate", object, pass, ...(agent && { agent }) });
    return new Mandate(this.client, object);
  }
}

/** An object of this program that somebody has given a mandate, perhaps before a restart. */
export class Mandate extends Behalf {
  constructor(
    client: Client,
    readonly object: string,
  ) {
    super(client);
  }

  get behalf(): OnBehalf {
    return { mandate: this.object };
  }
}
