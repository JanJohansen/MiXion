// Shares each flow as an object, and runs it when it is deployed (DESIGN 11).

import { checkValue, type Identity, type Json, MixionError, type ResolvedType } from "@mixion/core";
import type { DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import { checkFlow, EMPTY_FLOW, type FlowContent } from "../shared/flow";
import type { Engine } from "./engine";
import type { FileStore } from "./store";
import type { World } from "./world";

type FlowObject = OwnedObject<DefinitionOf<"Flow@1">>;

export interface StoredFlow {
  name: string;
  draft: FlowContent;
  active: FlowContent | null;
  autostart: boolean;
  createdBy: Identity;
  deployedBy?: Identity;
}

/** The key of a flow becomes a file name, and a part of the ids of its nodes. */
const KEY = /^[a-z0-9_-]{1,64}$/;
/** Device types change together when a program connects. */
const CHECK_DELAY_MS = 100;

export class Flows {
  readonly #flows = new Map<string, Flow>();

  constructor(
    readonly hub: Hub,
    readonly world: World,
    readonly engine: Engine,
    readonly store: FileStore<StoredFlow>,
  ) {
    engine.onChange((key) => this.#flows.get(key)?.publish());
    // What fits depends on the types of the objects, which can appear and change.
    let timer: ReturnType<typeof setTimeout> | undefined;
    world.onChange(() => {
      clearTimeout(timer);
      timer = setTimeout(() => this.#flows.forEach((flow) => flow.publish()), CHECK_DELAY_MS);
    });
  }

  async start(): Promise<void> {
    for (const [key, stored] of this.store.load(this.hub.onWarning)) {
      if (!KEY.test(key)) continue;
      const object = await this.hub.share("Flow@1", {
        key,
        name: stored.name,
        ins: { draft: stored.draft, autostart: stored.autostart },
        created: true,
        onRemove: () => this.#remove(key),
      });
      const flow = this.#add(key, object, stored);
      if (stored.autostart && stored.active) void flow.start();
    }
    await this.hub.offer("Flow@1", { label: "Flow", category: "Flows" }, (object, { by }) => {
      const key = object.id.slice(object.id.indexOf("/") + 1);
      if (!KEY.test(key)) {
        throw new MixionError("invalid_value", "The key of a flow must be lower-case letters, digits, _ and -");
      }
      const { draft, autostart } = object.ins;
      const flow = this.#add(key, object, {
        name: object.name,
        draft: draft.value ?? EMPTY_FLOW,
        active: null,
        autostart: autostart.value ?? true,
        createdBy: by,
      });
      flow.save();
      return () => this.#remove(key);
    });
  }

  /** The names of the flows that create nodes of such a type, in the draft or the active flow. */
  using(isWanted: (type: string) => boolean): string[] {
    const uses = (flow: FlowContent | null) =>
      Object.values(flow?.nodes ?? {}).some(({ create }) => create && isWanted(create));
    const found = [...this.#flows.values()].filter(({ stored }) => uses(stored.draft) || uses(stored.active));
    return found.map(({ stored }) => stored.name);
  }

  /** Puts a new version of a type into all drafts. Active flows get it when they are deployed. */
  async upgrade(name: string, type: ResolvedType): Promise<void> {
    for (const { object, stored } of this.#flows.values()) {
      const nodes: Record<string, Json> = {};
      for (const [id, { create, ins = {} }] of Object.entries(stored.draft.nodes ?? {})) {
        if (!create?.startsWith(`${name}@`)) continue;
        // The editor does not show settings that the type does not have, so nobody could remove them.
        const lost = Object.entries(ins).filter(([port, value]) => !type.ins[port] || checkValue(type.ins[port], value));
        const settings = lost.length > 0 && { ins: Object.fromEntries(lost.map(([port]) => [port, null])) };
        nodes[id] = { create: type.id, ...settings };
      }
      if (Object.keys(nodes).length > 0) await this.hub.object(object.id).port("ins.draft").patch({ nodes });
    }
  }

  #add(key: string, object: FlowObject, stored: StoredFlow): Flow {
    const flow = new Flow(key, object, stored, this);
    this.#flows.set(key, flow);
    return flow;
  }

  #remove(key: string): void {
    this.#flows.delete(key);
    this.store.remove(key);
    void this.engine.stop(key);
  }
}

class Flow {
  #isRunning = false;

  constructor(
    readonly key: string,
    readonly object: FlowObject,
    readonly stored: StoredFlow,
    readonly flows: Flows,
  ) {
    const { ins, outs, calls } = object;
    outs.active.set(stored.active);
    ins.draft.onChange((draft) => {
      stored.draft = draft ?? EMPTY_FLOW;
      flows.store.saveSoon(key, () => stored);
      this.publish();
    });
    ins.autostart.onChange((autostart) => {
      stored.autostart = autostart ?? true;
      this.save();
    });
    calls.deploy.handle((_, { by }) => this.deploy(by));
    calls.start.handle(() => this.start());
    calls.stop.handle(() => this.stop());
    this.publish();
  }

  save(): void {
    this.flows.store.save(this.key, this.stored);
  }

  async deploy(by: Identity): Promise<void> {
    const draft = structuredClone(this.stored.draft);
    const problems = checkFlow(draft, this.flows.world);
    if (Object.keys(problems).length > 0) {
      this.publish();
      const list = Object.entries(problems).map(([path, message]) => ({ path, message }));
      throw new MixionError("invalid_value", "The flow cannot be deployed", list);
    }
    this.stored.active = draft;
    this.stored.deployedBy = by;
    this.save();
    this.object.outs.active.set(draft);
    await this.start();
  }

  async start(): Promise<void> {
    const { active } = this.stored;
    if (!active) throw new MixionError("failed", "The flow has not been deployed yet");
    this.#isRunning = true;
    const applied = this.flows.engine.run(this.key, active);
    this.publish();
    await applied;
  }

  async stop(): Promise<void> {
    this.#isRunning = false;
    const applied = this.flows.engine.stop(this.key);
    this.publish();
    await applied;
  }

  /** Tells what is wrong with the active flow, and with the draft. */
  publish(): void {
    const { engine, world } = this.flows;
    const active = engine.problemsOf(this.key);
    const draft = world.isReady ? checkFlow(this.stored.draft, world) : {};
    const { status, problems } = this.object.outs;
    problems.set({
      ...active,
      ...Object.fromEntries(Object.entries(draft).map(([place, text]) => [`draft.${place}`, text])),
    });
    if (!this.#isRunning) status.set("stopped");
    else if (!active) status.set("starting");
    else status.set(Object.keys(active).length > 0 ? "problem" : "running");
  }
}
