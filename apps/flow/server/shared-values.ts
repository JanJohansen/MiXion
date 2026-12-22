// Values that all flows can use, such as "Somebody is home" (DESIGN 11.9). Each is an object that the
// hub saves, with a type of its own, so that everything else can use it like any other object.

import { isEqual, type Json, MixionError, type PortType, type TypeDef } from "@mixion/core";
import type { Cause, DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import { isShared, SHARED_PREFIX, SHARED_TAG } from "../shared/flow";

type Maker = OwnedObject<DefinitionOf<"SharedValues@1">>;
type Wanted = Parameters<Parameters<Maker["calls"]["make"]["handle"]>[0]>[0];
type Offered = Awaited<ReturnType<Hub["offer"]>>;

/** The flow server has other objects with these keys. Flows have keys in lower case. */
const TAKEN = ["Flows", "Functions", "SharedValues"];
/** How many flows and devices are remembered for each value. */
const MOST_SOURCES = 50;

export class SharedValues {
  /** By the id of the object. */
  readonly #offered = new Map<string, Offered>();
  #last: Promise<unknown> = Promise.resolve();

  constructor(readonly hub: Hub) {}

  /** Brings back those that the hub has saved. Call it before the flows start, since they need them. */
  async start(): Promise<void> {
    const found = this.hub.discover("*");
    await found.ready;
    const ours = found.objects.filter(({ id, type }) => isShared(type) && id.startsWith(`${this.hub.uid}/`));
    found.stop();
    for (const { id, type } of ours) {
      await this.#offer(id, type).catch((error) => this.hub.onWarning(`${id} is not used: ${error.message}`));
    }
    const maker = await this.hub.share("SharedValues@1", { key: "SharedValues", name: "Shared values" });
    maker.calls.make.handle((wanted) => {
      // Two at the same time could otherwise get the same name.
      const made = this.#last.then(() => this.#make(wanted));
      this.#last = made.catch(() => {});
      return made;
    });
  }

  async #make({ name: given, description = "", ...wanted }: Wanted): Promise<{ object: string }> {
    const name = given.trim();
    const key = keyOf(name);
    if (!key) throw new MixionError("invalid_value", "The name needs at least one letter from A to Z");
    const found = this.hub.discover("*");
    await found.ready;
    const isTaken = found.objects.some(({ id }) => id.toLowerCase() === `${this.hub.uid}/${key}`.toLowerCase());
    found.stop();
    if (isTaken || TAKEN.includes(key)) throw new MixionError("invalid_value", `There is already something called ${name}`);

    const type = await this.#defineType(key, definitionOf(wanted, description.trim()));
    await this.#offer(`${this.hub.uid}/${key}`, type);
    try {
      const { id } = await this.hub.create(type, { key, name });
      return { object: id };
    } catch (error) {
      await this.#withdraw(`${this.hub.uid}/${key}`);
      throw error;
    }
  }

  /** The hub remembers the types of values that were removed, and they cannot be changed. */
  async #defineType(key: string, definition: Omit<TypeDef, "name" | "version">): Promise<string> {
    const name = SHARED_PREFIX + key;
    let version = 1;
    while (await this.hub.describe(`${name}@${version}`).catch(() => null)) version++;
    return this.hub.defineType({ ...definition, name, version });
  }

  async #offer(id: string, type: string): Promise<void> {
    const offered = await this.hub.offer(type, { label: "Shared value", category: "Shared values", persist: true }, (node) => {
      follow(node, this.hub.uid);
      return () => void this.#withdraw(id).catch((error) => this.hub.onWarning(error.message));
    });
    this.#offered.set(id, offered);
  }

  async #withdraw(id: string): Promise<void> {
    const offered = this.#offered.get(id);
    this.#offered.delete(id);
    await offered?.remove();
  }
}

/**
 * The latest change counts, whoever makes it. What each flow or device said last is saved, since all
 * of them say it again after a restart, and that is not a change.
 */
function follow(node: any, self: string): void {
  const { ins, outs, calls } = node;
  const { value, saidLast } = outs;
  for (const out of [value, saidLast]) if (out.value !== null) out.set(out.value); // It is still true.

  /** The input shows what it was told last. With another value, setting it by hand could look like no change. */
  const correct = () => {
    if (!isEqual(ins.value.value, value.value)) void ins.value.set(value.value).catch(() => {});
  };
  const set = (next: Json) => {
    value.set(next);
    correct();
  };
  const said = (source: string, next: Json) => {
    const { [source]: before, ...others } = (saidLast.value ?? {}) as Record<string, Json>;
    if (isEqual(before, next)) return false;
    saidLast.set(Object.fromEntries([...Object.entries(others), [source, next]].slice(-MOST_SOURCES)));
    return true;
  };

  ins.value.onChange((next: Json, { by, source, stale }: Cause) => {
    const isNews = source ? !stale && next !== null && said(source, next) : by.client !== self && next !== null;
    if (isNews) set(next);
    else correct();
  });
  calls.set.handle(({ value: next }: { value: Json }) => set(next));
  // Only those that are on or off have it.
  if (typeof value.value === "boolean") calls.toggle.handle(() => set(!value.value));
  calls.rename.handle(({ name }: { name: string }) => node.rename({ name: name.trim() || node.name }));
}

/** "Somebody is home" becomes "SomebodyIsHome". */
function keyOf(name: string): string {
  const words = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/æ/gi, "ae").replace(/ø/gi, "oe").match(/[A-Za-z0-9]+/g) ?? [];
  const key = words.map((word) => word[0]!.toUpperCase() + word.slice(1)).join("").replace(/^\d+/, "").slice(0, 50);
  return key && key[0]!.toUpperCase() + key.slice(1);
}

function definitionOf({ kind, options = [], unit = "", range = [] }: Pick<Wanted, "kind" | "options" | "unit" | "range">, description: string) {
  const choices = [...new Set(options.map((option) => option.trim()).filter(Boolean))];
  if (kind === "choice" && choices.length < 2) throw new MixionError("invalid_value", "A choice needs at least two options");
  const [min, max] = range;
  if (range.length > 0 && !(range.length === 2 && min! < max!)) {
    throw new MixionError("invalid_value", "The range is the lowest and the highest number");
  }
  const type = {
    ...(kind === "choice" ? { type: "enum", options: choices } : { type: kind }),
    ...(kind === "number" && unit.trim() && { unit: unit.trim() }),
    ...(kind === "number" && range.length > 0 && { min, max }),
  } as PortType;
  const start = kind === "boolean" ? { default: false } : kind === "choice" ? { default: choices[0] } : {};
  return {
    description: description || "A value that all flows can use",
    tags: [SHARED_TAG],
    ins: {
      value: { ...type, multi: true, control: true, label: "Value", description: "Any number of flows can set it. The latest change counts" },
    },
    outs: {
      value: { ...type, ...start, label: "Value", description: "What it is now. It is kept after a restart" },
      saidLast: { type: "map", items: type, default: {}, detail: true, label: "Said last", description: "What each flow or device that is linked to it said last" },
    },
    calls: {
      set: { description: "Set it once, such as with an event from Send", args: { value: type } },
      ...(kind === "boolean" && { toggle: { description: "Turn it on or off, such as with a button" } }),
      rename: { detail: true, args: { name: "string" } },
    },
  } as Omit<TypeDef, "name" | "version">;
}
