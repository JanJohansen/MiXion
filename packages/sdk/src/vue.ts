// MiXion in Vue components: import { useHub, useValue } from "@mixion/sdk/vue"

import {
  type App,
  inject,
  type InjectionKey,
  onScopeDispose,
  readonly,
  type Ref,
  ref,
  type ShallowRef,
  shallowRef,
  toValue,
  watch,
} from "vue";
import type { Hub } from "./hub";
import type { Descriptor, DefinitionOf, Readable, RemoteObject, Status } from "./index";
import type { TypeName } from "./typed";

const key: InjectionKey<Hub> = Symbol("mixion");

/** Makes a hub available to all components: `app.use(mixion(createHub()))` */
export function mixion(hub: Hub): { install(app: App): void } {
  return { install: (app) => void app.provide(key, hub) };
}

export function useHub(): Hub {
  const hub = inject(key);
  if (!hub) throw new Error("No hub; call app.use(mixion(createHub())) first");
  return hub;
}

export function useStatus(hub = useHub()): Readonly<Ref<Status>> {
  const status = ref(hub.status);
  onScopeDispose(hub.onStatus((value) => (status.value = value)));
  return readonly(status);
}

export interface FoundObject<D = unknown> {
  id: string;
  object: RemoteObject<D>;
  /** Replaced when something changes, so that Vue sees it. */
  descriptor: Descriptor;
}

/** The objects of a type, kept up to date. */
export function useDiscover<const T extends TypeName>(
  type: T,
  query: Parameters<Hub["discover"]>[1] = {},
  hub = useHub(),
): Readonly<ShallowRef<FoundObject<DefinitionOf<T>>[]>> {
  const found = shallowRef<FoundObject<DefinitionOf<T>>[]>([]);
  const discovery = hub.discover(type, query);
  const update = () => {
    found.value = discovery.objects.map((object) => ({
      id: object.id,
      object,
      descriptor: object.descriptor,
    }));
  };
  discovery.on("added", update).on("changed", update).on("removed", update);
  onScopeDispose(() => discovery.stop());
  return found;
}

/**
 * The value of an in or out, for as long as the component exists. Pass a function if the port
 * can be another one later, for example because it comes from a prop.
 */
export function useValue<T>(
  port: Readable<T> | (() => Readable<T> | undefined),
  options?: { maxHz?: number },
): { value: Readonly<ShallowRef<T | null>>; stale: Readonly<Ref<boolean>> } {
  const value = shallowRef<T | null>(null);
  const stale = ref(false);
  watch(
    () => toValue(port),
    (port, _, onCleanup) => {
      value.value = null;
      stale.value = false;
      if (!port) return;
      const stop = port.subscribe((newValue, info) => {
        value.value = newValue;
        stale.value = info.stale;
      }, options);
      onCleanup(stop);
    },
    { immediate: true },
  );
  return { value, stale: readonly(stale) };
}
