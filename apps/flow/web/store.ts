// What all parts of the editor use.

import { applyPatch, diff, isEqual, isStream, type Json } from "@mixion/core";
import type { DefinitionOf, Hub, Readable, RemoteObject, ValueOf } from "@mixion/sdk";
import { whileSeen } from "@mixion/sdk/controls";
import { useValue } from "@mixion/sdk/vue";
import type { PluginControls } from "@mixion/ui/controls";
import { createLists, type ObjectItem } from "@mixion/ui/lists";
import { computed, inject, type InjectionKey, onScopeDispose, type Ref, ref, shallowRef, watch } from "vue";
import { EMPTY_FLOW, type FlowContent, type FlowNode, type Surroundings } from "../shared/flow";
import { type CodeContent, type CodeKind, codeType, contentOf, type KnownCode, type pluginsFor } from "./files";
import { type Change, splitType } from "./logic";

export type FlowObject = RemoteObject<DefinitionOf<"Flow@1">>;

type FunctionsType = DefinitionOf<"Functions@1">;

/** Functions and scripts. Without the permission `code`, the object is missing and the lists are empty. */
function useFunctions(objects: { value: Map<string, ObjectItem> }) {
  const object = computed(() => {
    const items = [...objects.value.values()];
    const found = items.find(({ descriptor }) => descriptor.lineage.includes("Functions@1") && descriptor.online);
    return found?.object as unknown as RemoteObject<FunctionsType> | undefined;
  });
  const { value: list } = useValue<ValueOf<FunctionsType["outs"]["functions"]>>(() => object.value?.outs.functions);
  const { value: scripts } = useValue<ValueOf<FunctionsType["outs"]["scripts"]>>(() => object.value?.outs.scripts);
  return { object, list: computed(() => list.value ?? {}), scripts: computed(() => scripts.value ?? {}) };
}

/** What "function.Sum@2" or "script.HallLight@1" consists of, or undefined for other types. */
export function codeOf(functions: Store["functions"], type = ""): (CodeContent & { name: string }) | undefined {
  const { kind, name, version } = codeType(type) ?? {};
  const own = knownCode(functions).find((own) => own.kind === kind && own.name === name);
  const content = own?.versions[String(version)];
  return own && content && { ...content, name: own.name };
}

export function knownCode({ list, scripts }: Store["functions"]): KnownCode {
  const listOf = (kind: CodeKind, all: Record<string, any>) =>
    Object.entries(all).map(([name, { type, old = {}, ...newest }]) => {
      const versions = Object.entries({ ...old, [splitType(type).version]: newest } as Record<string, CodeContent>);
      return { kind, name, versions: Object.fromEntries(versions.map(([key, content]) => [key, contentOf(content)])) };
    });
  return [...listOf("function", list.value), ...listOf("script", scripts.value)];
}

/** What the Host tells about the plugins, or nothing if this browser may not see it. */
export async function installedPlugins({ lists }: Store): Promise<Parameters<typeof pluginsFor>[1]> {
  const host = [...lists.objects.value.values()].find(({ descriptor }) => descriptor.type === "mixion.Host@2");
  const about = await host?.object.port("outs.about").get().catch(() => null);
  return (about ?? {}) as Parameters<typeof pluginsFor>[1];
}

export function createStore(hub: Hub, controls: PluginControls) {
  const lists = createLists(hub, { urlOf: (id) => `../explorer/#/object/${id}` });
  const { objects, types, offers } = lists;
  const offered = computed(() => new Set([...offers.value.values()].map(({ type }) => type)));
  // Reads the lists each time, so that Vue sees what a component depends on.
  const around: Surroundings = {
    type: (id) => types.value.get(id),
    typeOfObject: (id) => objects.value.get(id)?.descriptor.type,
    isOffered: (type) => offered.value.has(type),
    isA: lists.isA,
    areaOf: (type) => controls.bodies.value.get(type),
  };
  const flows = computed(() =>
    [...objects.value.values()]
      .filter(({ descriptor }) => descriptor.lineage.includes("Flow@1"))
      .sort((a, b) => a.descriptor.name.localeCompare(b.descriptor.name)),
  );
  // Of all flows, also those that are not shown.
  const folders = useOfEach(flows, "ins.folder");
  const states = useOfEach(flows, "outs.status");
  /** What makes shared values. It is missing while the flow server does not run. */
  const sharedValues = computed(
    () => [...objects.value.values()].find(({ descriptor }) => descriptor.type === "SharedValues@1" && descriptor.online)?.object,
  );
  return {
    hub,
    lists,
    around,
    controls,
    flows,
    folderOf: (id: string) => (folders.value.get(id) as string | null | undefined) ?? "",
    statusOf: (id: string) => states.value.get(id) as ValueOf<DefinitionOf<"Flow@1">["outs"]["status"]> | undefined,
    /** A flow server from before there were folders does not know them. */
    hasFolders: computed(() => Object.hasOwn(types.value.get("Flow@1")?.ins ?? {}, "folder")),
    /** There is somebody to ask for help with a flow. */
    hasAgents: computed(() => [...objects.value.values()].some(({ descriptor }) => descriptor.lineage.includes("Agent@1") && !descriptor.internal)),
    /** One from before functions had icons does not either. */
    hasIcons: computed(() => Object.hasOwn(types.value.get("Functions@1")?.calls.save?.args ?? {}, "icon")),
    functions: useFunctions(objects),
    sharedValues,
  };
}

/** The value of one port for each of these objects, by their ids. */
function useOfEach(items: { value: ObjectItem[] }, port: "ins.folder" | "outs.status") {
  const values = shallowRef<ReadonlyMap<string, Json | null>>(new Map());
  const stops = new Map<string, () => void>();
  const update = () => {
    const there = new Map(items.value.map(({ object }) => [object.id, object]));
    for (const [id, stop] of stops) {
      if (there.has(id)) continue;
      stop();
      stops.delete(id);
    }
    for (const [id, object] of there) {
      if (stops.has(id)) continue;
      try {
        stops.set(id, object.port(port as "outs.status").subscribe((value) => (values.value = new Map(values.value).set(id, value as Json | null))));
      } catch {
        stops.set(id, () => {}); // Its type has no such port.
      }
    }
  };
  watch(() => items.value, update, { immediate: true });
  return values;
}

export type Store = ReturnType<typeof createStore>;
export const storeKey: InjectionKey<Store> = Symbol("store");

export function useStore(): Store {
  return inject(storeKey)!;
}

/** The handle for an input or output, unless it is a stream, or the object has another version of the type without it. */
export function valuePort(store: Store, object: RemoteObject, port: string) {
  const [kind, name = ""] = port.split(".") as ["ins" | "outs", string];
  const type = store.around.type(object.descriptor.type);
  if (type && (!Object.hasOwn(type[kind], name) || isStream(type[kind][name]!))) return undefined;
  return object.port(port as `outs.${string}`);
}

// --- Values on nodes. A flow can have many ports, and some change all the time (DESIGN 11.11). ---

/** Updates each second, for all ports that are shown, and for the one that somebody points at. */
const USUAL_HZ = 2;
const NEAR_HZ = 10;

/** Whether an element can be seen, also when others or the edge of the diagram can cover it. */
export function useSeen(element: Ref<HTMLElement | null>): Readonly<Ref<boolean>> {
  const isSeen = ref(false);
  watch(element, (found, _, onCleanup) => {
    if (found) onCleanup(whileSeen(found, (value) => (isSeen.value = value)));
  }, { flush: "post", immediate: true });
  return isSeen;
}

/** Like `useValue`, but it keeps the latest value while the rate changes, and while `port` gives nothing. */
export function useShownValue(port: () => Readable<Json> | undefined, isNear: () => boolean) {
  const value = shallowRef<Json | null>(null);
  const stale = ref(false);
  let latest: Readable<Json> | undefined;
  watch([port, isNear], ([port, isNear], _, onCleanup) => {
    if (!port) return;
    if (port !== latest) [value.value, stale.value] = [null, false];
    latest = port;
    const stop = port.subscribe((newValue, info) => {
      value.value = newValue;
      stale.value = info.stale;
    }, { maxHz: isNear ? NEAR_HZ : USUAL_HZ });
    onCleanup(stop);
  }, { immediate: true });
  return { value, stale };
}

const MOST_UNDO = 100;
/** The hub may hold back a value for a moment, to limit the rate. */
const CATCH_UP_MS = 500;

/**
 * The draft of a flow, for one editor. A change is shown at once, and replaced by what the flow
 * server has when it has answered. Others can edit the same draft.
 */
export function useDraft(flow: FlowObject) {
  const { value: remote } = useValue<FlowContent>(flow.ins.draft);
  const draft = shallowRef<FlowContent>(EMPTY_FLOW);
  const isLoaded = ref(false);
  const problem = ref("");
  let pending = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const undoable = shallowRef<Change[]>([]);
  const redoable = shallowRef<Change[]>([]);

  const update = () => {
    if (pending > 0 || !remote.value) return;
    isLoaded.value = true;
    if (!isEqual(draft.value, remote.value)) draft.value = remote.value;
  };
  watch(remote, update, { immediate: true });
  onScopeDispose(() => clearTimeout(timer));

  /** Returns the change that brings back what was there. */
  async function apply(change: Change): Promise<Change | null> {
    const before = draft.value as Json;
    const after = applyPatch(before, change as Json);
    const back = diff(after, before) as Change | undefined;
    if (!back) return null;
    draft.value = after as FlowContent;
    problem.value = "";
    pending++;
    try {
      await flow.ins.draft.patch(change);
    } catch (error) {
      problem.value = `The change was not saved: ${(error as Error).message}`;
    } finally {
      pending--;
      clearTimeout(timer);
      if (isEqual(draft.value, remote.value)) update();
      else timer = setTimeout(update, problem.value ? 0 : CATCH_UP_MS);
    }
    return back;
  }

  const remember = async (change: Change, list: typeof undoable) => {
    const back = apply(change);
    const given = await back;
    if (given) list.value = [...list.value, given].slice(-MOST_UNDO);
  };
  const repeat = async (from: typeof undoable, to: typeof undoable) => {
    const change = from.value.at(-1);
    if (!change) return;
    from.value = from.value.slice(0, -1);
    await remember(change, to);
  };
  return {
    draft,
    isLoaded,
    problem,
    change: async (change: Change) => {
      redoable.value = [];
      await remember(change, undoable);
    },
    undo: () => repeat(undoable, redoable),
    redo: () => repeat(redoable, undoable),
    canUndo: computed(() => undoable.value.length > 0),
    canRedo: computed(() => redoable.value.length > 0),
  };
}

export type Draft = ReturnType<typeof useDraft>;

/** What a node is called, unless nothing is known about it. */
export function titleOf(store: Store, node: FlowNode, item: ObjectItem | undefined): string | undefined {
  if (node.name) return node.name;
  if (node.object) return item?.descriptor.name;
  return [...store.lists.offers.value.values()].find(({ type }) => type === node.create)?.label;
}

/** The object behind a node: a device, or what the flow server has created for it. */
export function objectOf(store: Store, flow: FlowObject, content: FlowContent, id: string): ObjectItem | undefined {
  const { objects } = store.lists;
  const node = content.nodes?.[id];
  if (node?.object) return objects.value.get(node.object);
  const ending = `/${flow.id.slice(flow.id.indexOf("/") + 1)}.${id}`;
  // Until the next deploy, it can have another version than the draft.
  const nameOf = (type = "") => splitType(type).name;
  for (const item of objects.value.values()) {
    const { parent, type } = item.descriptor;
    if (parent === flow.id && nameOf(type) === nameOf(node?.create) && item.descriptor.id.endsWith(ending)) return item;
  }
  return undefined;
}
