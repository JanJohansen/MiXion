// Groups of objects with scenes, such as "Evening" for the lamps in the kitchen (DESIGN 14.17).

import { isEqual, type Json, MixionError, type ResolvedType } from "@mixion/core";
import type { DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";
import { sceneIns } from "../shared/scenes";
import { adjustedTo, AS_IN_SCENE, changesIn, type Sliders, targetsOf, type Values } from "./targets";

type Node = OwnedObject<DefinitionOf<"Scenes@1">>;
const LONGEST_NAME = 60;

function nameIn(given: string): string {
  const name = given.trim();
  if (!name || name.length > LONGEST_NAME) throw new MixionError("invalid_value", `The name must have 1 to ${LONGEST_NAME} characters`);
  return name;
}

/** The objects that can be members, and their types. */
class House {
  readonly #found;
  readonly #types = new Map<string, ResolvedType>();

  constructor(readonly hub: Hub) {
    this.#found = hub.discover("*");
  }
  ready = () => this.#found.ready;
  find = (id: string) => this.#found.objects.find((object) => object.id === id);
  isOnline = (id: string) => this.find(id)?.descriptor.online ?? false;

  /** Must be called before `typeOf` can tell. */
  async learn(ids: readonly string[]): Promise<void> {
    const types = new Set(ids.flatMap((id) => this.find(id)?.type ?? []));
    await Promise.all([...types].map(async (type) => this.#types.has(type) || this.#types.set(type, await this.hub.describe(type))));
  }
  typeOf = (id: string) => this.#types.get(this.find(id)?.type ?? "");

  /** How these are now. Those that are offline, and values that are not known, are left out. */
  async read(ids: readonly string[]): Promise<Values> {
    await this.learn(ids);
    const read = async (id: string) => {
      const object = this.find(id)!;
      const values = await Promise.all(
        sceneIns(this.typeOf(id)!).map(async (name) => [name, (await object.port(`outs.${name}` as never as "outs.on").get()) as Json] as const),
      );
      return [id, Object.fromEntries(values.filter(([, value]) => value !== null))] as const;
    };
    return Object.fromEntries(await Promise.all(ids.filter(this.isOnline).map(read)));
  }

  /** Those that are offline are left out: a lamp that returns in the night must not turn itself on. */
  async set(values: Values): Promise<void> {
    const failed: string[] = [];
    const set = async ([id, ins]: [string, Values[string]]) => {
      const object = this.find(id)!;
      try {
        // A lamp gets its brightness and colour before it is turned on.
        const ordered = Object.entries(ins).sort(([a], [b]) => Number(a === "on") - Number(b === "on"));
        for (const [name, value] of ordered) await object.port(`ins.${name}` as never as "ins.on").set(value as never);
      } catch (error) {
        failed.push(`${object.name}: ${(error as Error).message}`);
      }
    };
    await Promise.all(Object.entries(values).filter(([id]) => this.isOnline(id)).map(set));
    if (failed.length > 0) throw new MixionError("failed", `Some could not be set. ${failed.join(". ")}`);
  }
}

class Group {
  /** The sliders as they were when everything was last set by them. */
  #used: Sliders;
  #last: Promise<unknown> = Promise.resolve();
  #isMoved = false;

  constructor(
    readonly node: Node,
    readonly house: House,
  ) {
    const { ins, outs, calls } = node;
    // What the hub has saved is stale until its owner says it again. All of it is still true.
    for (const out of [outs.scene, outs.isChanged, outs.scenes, outs.members, outs.values, outs.base]) {
      if (out.value !== null) out.set(out.value as never);
    }
    // After a restart nothing is set, also if a flow tells its value again.
    this.#used = this.#sliders();
    for (const slider of [ins.brightness, ins.colorTemperature]) slider.onChange(() => this.#move());
    calls.choose.handle(({ scene }) => this.#inTurn(() => this.#choose(scene)));
    calls.save.handle(({ scene }) => this.#inTurn(() => this.#save(nameIn(scene))));
    calls.forget.handle(({ scene }) => this.#inTurn(async () => this.#forget(scene)));
    calls.adjusted.handle(({ object, values }) => this.#inTurn(() => this.#adjusted(object, values as Values[string])));
    calls.rename.handle(({ name }) => node.rename({ name: nameIn(name) }));
  }

  setMembers(ids: readonly string[]): void {
    const members = [...new Set(ids)];
    const { outs } = this.node;
    outs.members.set(members);
    const kept = (values: Values): Values => Object.fromEntries(Object.entries(values).filter(([id]) => members.includes(id)));
    outs.base.set(kept(this.#base) as never);
    outs.values.set(Object.fromEntries(Object.entries(this.#values).map(([scene, values]) => [scene, kept(values)])) as never);
  }

  get #base(): Values {
    return (this.node.outs.base.value ?? {}) as Values;
  }
  get #values(): Record<string, Values> {
    return (this.node.outs.values.value ?? {}) as Record<string, Values>;
  }
  get #members(): string[] {
    return (this.node.outs.members.value ?? []) as string[];
  }
  #sliders(): Sliders {
    const { brightness, colorTemperature } = this.node.ins;
    return { brightness: brightness.value ?? 100, colorTemperature: colorTemperature.value };
  }

  #inTurn<T>(action: () => Promise<T>): Promise<T> {
    const result = this.#last.then(action);
    this.#last = result.catch(() => {});
    return result;
  }

  /** While the lamps are being set, only the latest place of a slider is kept. */
  #move(): void {
    if (this.#isMoved) return;
    this.#isMoved = true;
    const { hub } = this.house;
    this.#inTurn(() => this.#slide()).catch((error) => hub.onWarning(`${this.node.name}: ${error.message}`));
  }

  async #slide(): Promise<void> {
    this.#isMoved = false;
    const next = this.#sliders();
    if (isEqual({ ...next }, { ...this.#used })) return;
    await this.#needBase();
    const targets = (sliders: Sliders) => targetsOf(this.#base, sliders, this.house.typeOf);
    const changes = changesIn(targets(this.#used), targets(next));
    this.#used = next;
    this.#tellIfChanged();
    await this.house.set(changes);
  }

  /** Without a scene, the sliders begin from how everything is. */
  async #needBase(): Promise<void> {
    if (Object.keys(this.#base).length === 0) this.node.outs.base.set((await this.house.read(this.#members)) as never);
    await this.house.learn(this.#members);
  }

  #tellIfChanged(): void {
    const { scene, isChanged } = this.node.outs;
    const isMoved = !isEqual({ ...this.#used }, { ...AS_IN_SCENE });
    isChanged.set(isMoved || (!!scene.value && !isEqual(this.#base, this.#values[scene.value] ?? {})));
  }

  async #adjusted(id: string, now: Values[string]): Promise<void> {
    if (!this.#members.includes(id)) throw new MixionError("not_found", `${id} does not belong to this group`);
    await this.#needBase();
    const type = this.house.typeOf(id);
    if (!type) return; // It has gone.
    this.node.outs.base.set({ ...this.#base, [id]: adjustedTo(this.#base[id] ?? {}, now, this.#used, type) } as never);
    this.#tellIfChanged();
  }

  async #choose(scene: string): Promise<void> {
    const values = this.#values[scene];
    if (!values) throw new MixionError("not_found", `There is no scene ${scene}`);
    await this.house.learn(this.#members);
    await this.#begin(scene, values);
    await this.house.set(targetsOf(values, AS_IN_SCENE, this.house.typeOf));
  }

  async #save(scene: string): Promise<void> {
    // What a member that is offline had in this scene is kept.
    const values = { ...this.#values[scene], ...(await this.house.read(this.#members)) };
    if (Object.keys(values).length === 0) throw new MixionError("failed", "Nothing in the group can be read at the moment");
    this.#setValues({ ...this.#values, [scene]: values });
    await this.#begin(scene, values);
  }

  #forget(scene: string): void {
    const { [scene]: found, ...others } = this.#values;
    if (!found) throw new MixionError("not_found", `There is no scene ${scene}`);
    this.#setValues(others);
    const { outs } = this.node;
    if (outs.scene.value === scene) outs.scene.set("");
  }

  #setValues(values: Record<string, Values>): void {
    this.node.outs.values.set(values as never);
    this.node.outs.scenes.set(Object.keys(values));
  }

  /** The sliders begin again, which does not change anything. */
  async #begin(scene: string, base: Values): Promise<void> {
    const { ins, outs } = this.node;
    this.#used = { ...AS_IN_SCENE };
    outs.base.set(base as never);
    outs.scene.set(scene);
    outs.isChanged.set(false);
    await Promise.all([ins.brightness.set(AS_IN_SCENE.brightness), ins.colorTemperature.set(AS_IN_SCENE.colorTemperature as never)]);
  }
}

/** Brings back the groups that the hub has saved, and makes new ones. */
export async function startScenes(hub: Hub): Promise<void> {
  const house = new House(hub);
  await house.ready();
  const groups = new Map<string, Group>();
  const share = async (key: string, name: string) => {
    const node = await hub.share("Scenes@1", { key, name, persist: true });
    const group = new Group(node, house);
    groups.set(node.id, group);
    return group;
  };

  const saved = hub.discover("Scenes@1");
  await saved.ready;
  const ours = saved.objects.filter(({ id }) => id.startsWith(`${hub.uid}/`));
  saved.stop();
  for (const { id, name } of ours) await share(id.slice(hub.uid.length + 1), name);

  const groupOf = (id: string) => {
    const group = groups.get(id);
    if (!group) throw new MixionError("not_found", `There is no group ${id}`);
    return group;
  };
  const check = (members: readonly string[]) => {
    const wrong = members.find((id) => !house.find(id) || groups.has(id));
    if (wrong) throw new MixionError("invalid_value", `${wrong} cannot belong to a group`);
  };
  const { calls } = await hub.share("ScenesMaker@1", { key: "ScenesMaker", name: "Groups with scenes" });
  calls.make.handle(async ({ name, members = [] }) => {
    check(members);
    let number = groups.size + 1;
    while (groups.has(`${hub.uid}/scenes${number}`)) number++;
    const group = await share(`scenes${number}`, nameIn(name));
    group.setMembers(members);
    return { object: group.node.id };
  });
  calls.setMembers.handle(({ object, members }) => {
    const group = groupOf(object);
    check(members.filter((id) => !((group.node.outs.members.value ?? []) as string[]).includes(id)));
    group.setMembers(members);
  });
  calls.remove.handle(async ({ object }) => {
    const { node } = groupOf(object);
    groups.delete(object);
    await node.remove();
  });
}
