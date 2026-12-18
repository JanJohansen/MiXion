// Shares each flow as an object, and runs it when it is deployed (DESIGN 11). The hub saves the
// flows, and asks for them again when this program has been away.

import { diff, type Identity, isEqual, type Json, MixionError } from "@mixion/core";
import type { DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import { checkFlow, EMPTY_FLOW, type FlowContent, isShared, newKey } from "../shared/flow";
import { withPlaces } from "../shared/layout";
import type { Engine } from "./engine";
import type { OldFiles } from "./old-files";
import type { World } from "./world";

type FlowObject = OwnedObject<DefinitionOf<"Flow@1">>;

export interface OldFlow {
  name: string;
  draft: FlowContent;
  active: FlowContent | null;
  autostart: boolean;
  deployedBy?: Identity;
}

/** The key of a flow is a part of the ids of its nodes, "flow/evening.motion". */
const KEY = /^[a-z0-9_-]{1,64}$/;
/** Device types change together when a program connects. */
const CHECK_DELAY_MS = 100;

export class Flows {
  readonly #flows = new Map<string, Flow>();

  constructor(
    readonly hub: Hub,
    readonly world: World,
    readonly engine: Engine,
  ) {
    engine.onChange((key) => this.#flows.get(key)?.publish());
    // What fits depends on the types of the objects, which can appear and change.
    let timer: ReturnType<typeof setTimeout> | undefined;
    world.onChange(() => {
      clearTimeout(timer);
      timer = setTimeout(() => this.#flows.forEach((flow) => flow.publish()), CHECK_DELAY_MS);
    });
  }

  async start(old: OldFiles<OldFlow>): Promise<void> {
    const options = { label: "Flow", category: "Flows", persist: true };
    await this.hub.offer("Flow@1", options, (object) => {
      const key = object.id.slice(object.id.indexOf("/") + 1);
      if (!KEY.test(key)) {
        throw new MixionError("invalid_value", "The key of a flow must be lower-case letters, digits, _ and -");
      }
      const { active, deployedBy } = old.found.get(key) ?? {};
      if (active && !object.outs.active.value) {
        object.outs.active.set(active);
        if (deployedBy) object.outs.deployedBy.set(deployedBy);
      }
      const flow = new Flow(key, object, this);
      this.#flows.set(key, flow);
      flow.restore();
      return () => {
        this.#flows.delete(key);
        void this.engine.stop(key, null);
      };
    });
    for (const [key, { name, draft, autostart }] of old.found) {
      if (!this.#flows.has(key)) await this.hub.create("Flow@1", { key, name, ins: { draft, autostart } });
    }
    old.finish();
    await this.#shareKinds();
  }

  /** For agents, who may not see what others offer, and may not make objects themselves. */
  async #shareKinds(): Promise<void> {
    const { outs, calls } = await this.hub.share("Flows@1", { key: "Flows", name: "What flows can be made of" });
    const publish = () => {
      // A shared value is made once, and is then an object.
      const kinds = this.world.offers
        .filter(({ type }) => type !== "Flow@1" && !isShared(type))
        .map(({ type, label = "", category = "" }) => ({ type, label, category }))
        .sort((a, b) => (a.type < b.type ? -1 : 1));
      if (!isEqual(kinds, outs.kinds.value ?? null)) outs.kinds.set(kinds);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    this.world.onChange(() => {
      clearTimeout(timer);
      timer = setTimeout(publish, CHECK_DELAY_MS);
    });
    publish();
    calls.make.handle(async ({ name: given, draft }) => {
      const name = given.trim() || "Flow";
      const key = newKey(name, (key) => this.#flows.has(key));
      const placed = withPlaces({ ...EMPTY_FLOW, ...draft }, this.world);
      const { id } = await this.hub.create("Flow@1", { key, name, ins: { draft: placed } });
      return { flow: id, problems: checkFlow(placed, this.world) };
    });
  }

  /** False if the hub has saved a flow that could not be started again. */
  get isComplete(): boolean {
    const isOurFlow = ({ id, type }: { id: string; type: string }) =>
      type.startsWith("Flow@") && id.startsWith(`${this.hub.uid}/`);
    const saved = [...this.world.objects.values()].filter(isOurFlow);
    return this.world.isReady && saved.every(({ id }) => this.#flows.has(id.slice(id.indexOf("/") + 1)));
  }

  /** The names of the flows that create nodes of such a type, in the draft or the active flow. */
  using(isWanted: (type: string) => boolean): string[] {
    const uses = (flow: FlowContent | null) =>
      Object.values(flow?.nodes ?? {}).some(({ create }) => create && isWanted(create));
    const found = [...this.#flows.values()].filter(({ draft, active }) => uses(draft) || uses(active));
    return found.map(({ object }) => object.name);
  }
}

class Flow {
  #isRunning = false;

  constructor(
    readonly key: string,
    readonly object: FlowObject,
    readonly flows: Flows,
  ) {
    const { ins, calls } = object;
    ins.draft.onChange(() => this.publish());
    calls.deploy.handle((_, { by }) => this.deploy(by));
    calls.start.handle(() => this.start());
    calls.stop.handle(() => this.stop());
    calls.rename.handle(({ name }) => object.rename({ name: name.trim() || object.name }));
    calls.changeDraft.handle(({ from, to }) => this.changeDraft(from, to));
    calls.deployDraft.handle(({ draft }, { by }) => {
      this.#requireSame(draft);
      return this.deploy(by);
    });
  }

  get draft(): FlowContent {
    return this.object.ins.draft.value ?? EMPTY_FLOW;
  }

  get active(): FlowContent | null {
    return this.object.outs.active.value;
  }

  /** Continues with what the hub has saved. */
  restore(): void {
    const { active, deployedBy } = this.object.outs;
    for (const out of [active, deployedBy]) out.set(out.value as any); // It is still true.
    if (this.active && (this.object.ins.autostart.value ?? true)) void this.start();
    else {
      void this.flows.engine.stop(this.key, this.active);
      this.publish();
    }
  }

  /** Where nodes are, and what they show, is for people, and makes no difference to what a flow does. */
  #requireSame(seen: FlowContent): void {
    const partsOf = ({ nodes = {}, links = {} }: FlowContent): Json => [
      Object.fromEntries(
        Object.entries(nodes).map(([id, { object = "", create = "", name = "", ins = {} }]) => [id, [object, create, name, ins as Json]]),
      ),
      Object.fromEntries(Object.entries(links).map(([id, { from, to, exclusive = false }]) => [id, [from, to, exclusive]])),
    ];
    if (isEqual(partsOf(seen), partsOf(this.draft))) return;
    throw new MixionError("failed", "Somebody has changed the draft since it was read");
  }

  async changeDraft(from: FlowContent, to: FlowContent): Promise<{ problems: Record<string, string> }> {
    this.#requireSame(from);
    const { draft } = this;
    const { world } = this.flows;
    const isKept = ([id]: [string, unknown]) => Object.hasOwn(to.nodes ?? {}, id);
    const layout = Object.fromEntries(Object.entries(draft.layout ?? {}).filter(isKept));
    const nodes = Object.fromEntries(
      Object.entries(to.nodes ?? {}).map(([id, node]) => {
        const { shown } = draft.nodes?.[id] ?? {};
        return [id, shown && !node.shown?.length ? { ...node, shown } : node];
      }),
    );
    const next = withPlaces({ nodes, links: to.links ?? {}, layout }, world);
    // As a patch, so that a node that somebody moves meanwhile stays where it was put.
    const change = diff(draft as Json, next as Json);
    if (change !== undefined) await this.object.ins.draft.patch(change as never);
    return { problems: checkFlow(next, world) };
  }

  async deploy(by: Identity): Promise<void> {
    const draft = structuredClone(this.draft);
    const problems = checkFlow(draft, this.flows.world);
    if (Object.keys(problems).length > 0) {
      this.publish();
      const list = Object.entries(problems).map(([path, message]) => ({ path, message }));
      throw new MixionError("invalid_value", "The flow cannot be deployed", list);
    }
    this.object.outs.active.set(draft);
    this.object.outs.deployedBy.set({ ...by });
    await this.start();
  }

  async start(): Promise<void> {
    const { active } = this;
    if (!active) throw new MixionError("failed", "The flow has not been deployed yet");
    this.#isRunning = true;
    const applied = this.flows.engine.run(this.key, active);
    this.publish();
    await applied;
  }

  async stop(): Promise<void> {
    this.#isRunning = false;
    const applied = this.flows.engine.stop(this.key, this.active);
    this.publish();
    await applied;
  }

  /** Tells what is wrong with the active flow, and with the draft. */
  publish(): void {
    const { engine, world } = this.flows;
    const active = engine.problemsOf(this.key);
    const draft = world.isReady ? checkFlow(this.draft, world) : {};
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
