// Reads agents, and tells when they are changed.

import { isEqual, MixionError } from "@mixion/core";
import type { Discovery, Hub } from "@mixion/sdk";
import type { DefinitionOf } from "@mixion/sdk";
import type { Definition } from "./program";

const PORTS = ["harness", "model", "instructions"] as const;
type Listener = (isChanged: (definition: Definition) => boolean) => void;

export class Agents {
  readonly #found: Discovery<DefinitionOf<"Agent@1">>;
  readonly #watched = new Map<string, { listeners: Set<Listener>; stop: () => void }>();

  constructor(readonly hub: Hub) {
    this.#found = hub.discover("Agent@1");
  }

  /** What a conversation needs. Nothing in it changes when the agent does. */
  async read(id: string | null): Promise<Definition> {
    if (!id) throw new MixionError("invalid_value", "A conversation needs an agent");
    await this.#found.ready;
    const agent = this.#found.objects.find((object) => object.id === id);
    if (!agent) throw new MixionError("not_found", `There is no agent ${id}`);
    const [harness, model, instructions] = await Promise.all([
      agent.ins.harness.get(),
      agent.ins.model.get(),
      agent.ins.instructions.get(),
    ]);
    const { name } = agent.descriptor;
    if (!model) throw new MixionError("invalid_value", `${name} has no model yet`);
    return { name, harness: harness ?? "", model, instructions: instructions ?? "" };
  }

  /** Calls the listener when the agent is known, and each time it changes. The result ends it. */
  watch(id: string, listener: Listener): () => void {
    const watched = this.#watched.get(id) ?? this.#start(id);
    watched.listeners.add(listener);
    void this.read(id).then(
      (now) => watched.listeners.has(listener) && listener((definition) => !isSame(definition, now)),
      () => {}, // It has been removed, or has no model any more. The conversation can go on.
    );
    return () => {
      watched.listeners.delete(listener);
      if (watched.listeners.size > 0 || this.#watched.get(id) !== watched) return;
      watched.stop();
      this.#watched.delete(id);
    };
  }

  #start(id: string) {
    const agent = this.hub.object(id, "Agent@1");
    const listeners = new Set<Listener>();
    const tell = (_: unknown, { stale }: { stale: boolean }) => {
      if (stale) return;
      void this.read(id).then(
        (now) => listeners.forEach((listener) => listener((definition) => !isSame(definition, now))),
        () => {},
      );
    };
    const stops = PORTS.map((port) => agent.ins[port].subscribe(tell));
    const watched = { listeners, stop: () => stops.forEach((stop) => stop()) };
    this.#watched.set(id, watched);
    return watched;
  }
}

const isSame = (a: Definition, b: Definition) =>
  isEqual(a.model, b.model) && a.instructions === b.instructions && a.harness === b.harness;
