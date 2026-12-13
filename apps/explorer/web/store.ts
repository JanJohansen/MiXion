// Everything the hub knows about, kept up to date for all views.

import type { LinkInfo, Offer, ResolvedType } from "@mixion/core";
import type { Hub, RemoteObject } from "@mixion/sdk";
import { computed, inject, type InjectionKey, shallowRef, triggerRef } from "vue";

export interface ObjectItem {
  object: RemoteObject;
  descriptor: RemoteObject["descriptor"];
}

export function createStore(hub: Hub) {
  const objects = shallowRef(new Map<string, ObjectItem>());
  const types = shallowRef(new Map<string, ResolvedType>());
  const offers = shallowRef(new Map<string, Offer>());
  const links = shallowRef(new Map<string, LinkInfo>());

  const setObject = (object: RemoteObject) => {
    objects.value.set(object.id, { object, descriptor: object.descriptor });
    triggerRef(objects);
  };
  hub
    .discover("*", { internal: true })
    .on("added", setObject)
    .on("changed", setObject)
    .on("removed", ({ id }) => {
      objects.value.delete(id);
      triggerRef(objects);
    });

  const keep = <T extends { id: string }>(
    list: { value: Map<string, T> },
    source: { watch(onFound: (item: T) => void, onRemoved: (item: T) => void): void },
  ) => {
    source.watch(
      (item) => (list.value = new Map(list.value).set(item.id, item)),
      ({ id }) => {
        const next = new Map(list.value);
        next.delete(id);
        list.value = next;
      },
    );
  };
  keep(types, hub.types);
  keep(offers, hub.offers);
  keep(links, hub.links);

  return {
    hub,
    objects,
    types,
    offers,
    links,
    isA: (id: string, ancestor: string) =>
      id === ancestor || (types.value.get(id)?.lineage.includes(ancestor) ?? false),
    /** Links by port, such as "knob-1/main#outs.value". */
    linksByPort: computed(() => {
      const result = new Map<string, LinkInfo[]>();
      for (const link of links.value.values()) {
        for (const ref of [link.from, link.to]) result.set(ref, [...(result.get(ref) ?? []), link]);
      }
      return result;
    }),
  };
}

export type Store = ReturnType<typeof createStore>;
export const storeKey: InjectionKey<Store> = Symbol("store");

export function useStore(): Store {
  return inject(storeKey)!;
}
