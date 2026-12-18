// What all views of the Explorer use.

import type { Hub } from "@mixion/sdk";
import { createLists } from "@mixion/ui/lists";
import { computed, inject, type InjectionKey } from "vue";
import { routeTo } from "./route";

export function createStore(hub: Hub) {
  const lists = createLists(hub, { urlOf: (id) => routeTo("object", id) });
  return {
    hub,
    lists,
    ...lists,
    /** What somebody offers to make, by type. */
    categories: computed(() => new Map([...lists.offers.value.values()].map(({ type, category }) => [type, category]))),
  };
}

export type Store = ReturnType<typeof createStore>;
export const storeKey: InjectionKey<Store> = Symbol("store");

export function useStore(): Store {
  return inject(storeKey)!;
}
