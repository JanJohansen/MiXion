// The dashboards, which the hub saves (DESIGN 14.16). Each has a type of its own, with a port for
// each tile that a flow decides. The other tiles are only used by the page.

import { MixionError, type ResolvedType } from "@mixion/core";
import type { DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import { type Content, flowPorts } from "../shared/tiles";

type Node = OwnedObject<DefinitionOf<"Dashboard@1">>;

const PLAIN = "Dashboard@1";
const PREFIX = "dashboard.";
const splitType = (type: string) => {
  const at = type.lastIndexOf("@");
  return { name: type.slice(0, at), version: Number(type.slice(at + 1)) };
};

/** "Living room" becomes "dashboard.LivingRoom". */
function typeNameOf(name: string): string {
  const words = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/æ/gi, "ae").replace(/ø/gi, "oe").match(/[A-Za-z0-9]+/g) ?? [];
  const joined = words.map((word) => word[0]!.toUpperCase() + word.slice(1)).join("").replace(/^\d+/, "").slice(0, 50);
  return PREFIX + (joined ? joined[0]!.toUpperCase() + joined.slice(1) : "Page");
}

class Dashboards {
  readonly #nodes = new Map<string, Node>();
  /** The name of the type of each, without its version. */
  readonly #names = new Map<string, string>();
  #last: Promise<unknown> = Promise.resolve();

  constructor(readonly hub: Hub) {}

  async start(): Promise<void> {
    const saved = this.hub.discover(PLAIN);
    await saved.ready;
    const ours = saved.objects.filter(({ id, type }) => id.startsWith(`${this.hub.uid}/`) && type !== PLAIN);
    // Before any other gets a name.
    for (const { id, type } of ours) this.#names.set(id, splitType(type).name);
    for (const { id, type, name } of ours) {
      const key = id.slice(this.hub.uid.length + 1);
      const share = (type: string) => this.hub.share(type, { key, name, persist: true, created: true, onRemove: () => this.#forget(id) });
      const node = (await share(type).catch((error: Error) => {
        this.hub.onWarning(`${name} gets a new type: ${error.message}`);
        this.#names.delete(id);
        return share(PLAIN);
      })) as unknown as Node;
      this.#add(node);
      this.#adapt(id);
    }
    // Those that are made are plain, until others can see them.
    saved.on("added", ({ id }) => this.#adapt(id));
    await this.hub.offer(PLAIN, { label: "Dashboard", category: "Display", persist: true }, (node) => {
      this.#add(node);
      return () => this.#forget(node.id);
    });
    for (const id of this.#nodes.keys()) this.#adapt(id);
    await this.#last;
  }

  #add(node: Node): void {
    this.#nodes.set(node.id, node);
    node.calls.rename.handle(({ name }) => node.rename({ name: name.trim() || node.name }));
    node.calls.press.handle(async ({ button }) => {
      const { events } = await node.describe();
      if (!Object.hasOwn(events, button)) throw new MixionError("not_found", `${node.name} has no button "${button}"`);
      node.port(`events.${button}`).emit({});
    });
    node.ins.content.onChange(() => this.#adapt(node.id));
  }

  #forget(id: string): void {
    this.#nodes.delete(id);
    this.#names.delete(id);
  }

  /** One after the other, since two at the same time could get the same name. */
  #adapt(id: string): void {
    this.#last = this.#last
      .then(() => this.#fit(id))
      .catch((error: Error) => {
        // After a lost connection, all of them are looked at again.
        if (this.hub.status === "online") this.hub.onWarning(`${this.#nodes.get(id)?.name ?? id}: ${error.message}`);
      });
  }

  /** Gives it the type that its tiles ask for. */
  async #fit(id: string): Promise<void> {
    const node = this.#nodes.get(id);
    if (!node) return;
    const wanted = flowPorts((node.ins.content.value as Content | null)?.tiles ?? {});
    const now = await node.describe();
    const { ins, events } = ownPorts(now);
    const isNew = now.id === PLAIN;
    const isSame = includes(ins, wanted.ins) && includes(events, wanted.events);
    const isAddition = includes(wanted.ins, ins) && includes(wanted.events, events);
    if (!isNew && isSame && isAddition) return;

    const name = this.#names.get(id) ?? this.#freeName(node.name);
    this.#names.set(id, name);
    const canStay = !isNew && isAddition;
    const version = canStay ? splitType(now.id).version : await this.#freeVersion(name);
    const type: string = await this.hub.defineType({ name, version, extends: PLAIN, description: "A dashboard", icon: "squares-four", ...wanted });
    if (!canStay) await node.retype(type);
  }

  #freeName(of: string): string {
    const wanted = typeNameOf(of);
    const taken = new Set([...this.#names.values()].map((name) => name.toLowerCase()));
    for (let number = 1; ; number++) {
      const name = number === 1 ? wanted : `${wanted}${number}`;
      if (!taken.has(name.toLowerCase())) return name;
    }
  }

  /** The hub remembers the types that were used before, and they cannot be changed. */
  async #freeVersion(name: string): Promise<number> {
    let version = 1;
    while (await this.hub.describe(`${name}@${version}`).catch(() => null)) version++;
    return version;
  }
}

type Labels = Record<string, { label?: string }>;
/** True if `all` has everything in `some`, with the same labels: the hub keeps the shortest of two. */
const includes = (all: Labels, some: Labels) => Object.entries(some).every(([name, { label }]) => all[name]?.label === label);

function ownPorts({ ins: { content: _, ...ins }, events }: ResolvedType): { ins: Labels; events: Labels } {
  return { ins, events };
}

export const startDashboards = (hub: Hub): Promise<void> => new Dashboards(hub).start();
