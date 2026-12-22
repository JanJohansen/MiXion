// Shares each flow as an object, and runs it when it is deployed (DESIGN 11). The hub saves the
// flows, and asks for them again when this program has been away.

import { type Action, actionFor, diff, type Identity, isEqual, type Json, MixionError } from "@mixion/core";
import { type Asker, type DefinitionOf, type Hub, Mandate, type OwnedObject } from "@mixion/sdk";
import { checkFlow, EMPTY_FLOW, findPort, type FlowContent, isShared, newKey, splitEnd } from "../shared/flow";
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
    await this.#shareNodeTypes();
  }

  /** For agents, who may not see what others offer, and may not make objects themselves. */
  async #shareNodeTypes(): Promise<void> {
    const { outs, calls } = await this.hub.share("Flows@1", { key: "Flows", name: "What flows can be made of" });
    const publish = () => {
      // A shared value is made once, and is then an object.
      const nodeTypes = this.world.offers
        .filter(({ type }) => type !== "Flow@1" && !isShared(type))
        .map(({ type, label = "", category = "" }) => ({ type, label, category }))
        .sort((a, b) => (a.type < b.type ? -1 : 1));
      if (!isEqual(nodeTypes, outs.nodeTypes.value ?? null)) outs.nodeTypes.set(nodeTypes);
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
    calls.deploy.handle((_, caller) => this.deploy(caller));
    calls.start.handle(() => this.start());
    calls.stop.handle(() => this.stop());
    calls.rename.handle(({ name }) => object.rename({ name: name.trim() || object.name }));
    calls.changeDraft.handle(({ from, to }) => this.changeDraft(from, to));
    calls.deployDraft.handle(({ draft }, caller) => {
      this.#requireSame(draft);
      return this.deploy(caller);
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
    const { active, deployedBy, hasMandate } = this.object.outs;
    for (const out of [active, deployedBy, hasMandate]) out.set(out.value as any); // It is still true.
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

  async deploy({ by, asker }: { by: Identity; asker?: Asker }): Promise<void> {
    if (!asker) throw new MixionError("denied", "The flow server needs the permission `act`, to run flows for whoever deploys them");
    const draft = structuredClone(this.draft);
    let problems = checkFlow(draft, this.flows.world);
    const isRight = Object.keys(problems).length === 0;
    if (isRight) problems = await findForbidden(draft, this.flows.world, asker);
    if (Object.keys(problems).length > 0) {
      this.publish();
      const list = Object.entries(problems).map(([path, message]) => ({ path, message }));
      throw new MixionError(isRight ? "denied" : "invalid_value", "The flow cannot be deployed", list);
    }
    const { active, deployedBy, hasMandate } = this.object.outs;
    await asker.giveMandate(this.object.id);
    hasMandate.set(true);
    active.set(draft);
    deployedBy.set({ ...by });
    await this.start();
  }

  async start(): Promise<void> {
    const { active } = this;
    if (!active) throw new MixionError("failed", "The flow has not been deployed yet");
    this.#isRunning = true;
    const { hub, engine } = this.flows;
    const mandate = this.object.outs.hasMandate.value ? new Mandate(hub, this.object.id) : null;
    const applied = engine.run(this.key, active, mandate);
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

/** What whoever asks may not do themselves, by place. A flow does it with their permissions (DESIGN 11.5). */
async function findForbidden({ nodes = {}, links = {} }: FlowContent, world: World, asker: Asker): Promise<Record<string, string>> {
  const needs: { place: string; action: Action; of: string; name: string }[] = [];
  for (const [id, { create, name }] of Object.entries(nodes)) {
    if (create) needs.push({ place: `nodes.${id}`, action: "create", of: create, name: name || create });
  }
  for (const [id, { from, to }] of Object.entries(links)) {
    for (const [end, side] of [[from, "from"], [to, "to"]] as const) {
      const { node, name } = splitEnd(end);
      const of = nodes[node]?.object;
      const known = of ? world.objects.get(of) : undefined;
      const type = known && world.type(known.type);
      const port = type && findPort(type, name, side);
      if (!of || !port) continue; // A part of the flow itself, or not there yet.
      needs.push({ place: `links.${id}`, action: side === "from" ? "read" : actionFor(type, port), of, name: known.name });
    }
  }
  const problems: Record<string, string> = {};
  for (const action of new Set(needs.map(({ action }) => action))) {
    const wanted = needs.filter((need) => need.action === action);
    const allowed = await asker.may(action, [...new Set(wanted.map(({ of }) => of))]);
    for (const { place, of, name } of wanted) {
      if (!allowed.has(of)) problems[place] ??= `Whoever deploys it needs the permission to ${action} ${name}`;
    }
  }
  return problems;
}
