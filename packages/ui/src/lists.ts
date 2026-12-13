// Everything the hub knows about, kept up to date for all components.

import type { LinkInfo, Offer, ResolvedType } from "@mixion/core";
import type { Hub, RemoteObject } from "@mixion/sdk";
import { computed, inject, type InjectionKey, shallowRef, triggerRef } from "vue";

export interface ObjectItem {
  object: RemoteObject;
  descriptor: RemoteObject["descriptor"];
}

export interface ListOptions {
  /** The address that shows an object. Without it, objects are shown without links. */
  urlOf?: (object: string) => string;
}

/** A connector can share a thousand objects at once, and a page must not be drawn again for each. */
function together(action: () => void, waitMs = 30): () => void {
  let isWaiting = false;
  return () => {
    if (isWaiting) return;
    isWaiting = true;
    setTimeout(() => {
      isWaiting = false;
      action();
    }, waitMs);
  };
}

export function createLists(hub: Hub, { urlOf }: ListOptions = {}) {
  const objects = shallowRef(new Map<string, ObjectItem>());
  const types = shallowRef(new Map<string, ResolvedType>());
  const offers = shallowRef(new Map<string, Offer>());
  const links = shallowRef(new Map<string, LinkInfo>());

  const objectsChanged = together(() => triggerRef(objects));
  const setObject = (object: RemoteObject) => {
    objects.value.set(object.id, { object, descriptor: object.descriptor });
    objectsChanged();
  };
  hub
    .discover("*", { internal: true })
    .on("added", setObject)
    .on("changed", setObject)
    .on("removed", ({ id }) => {
      objects.value.delete(id);
      objectsChanged();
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
    objects,
    types,
    offers,
    links,
    urlOf,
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

export type Lists = ReturnType<typeof createLists>;

/** Provide the lists with this key. The components in this package use them. */
export const listsKey: InjectionKey<Lists> = Symbol("lists");

export function useLists(): Lists {
  return inject(listsKey)!;
}
