// What all views of the Explorer use.

import type { Hub } from "@mixion/sdk";
import { createLists } from "@mixion/ui/lists";
import { inject, type InjectionKey } from "vue";
import { routeTo } from "./route";

export function createStore(hub: Hub) {
  const lists = createLists(hub, { urlOf: (id) => routeTo("object", id) });
  return {
    hub,
    lists,
    ...lists,
  };
}

export type Store = ReturnType<typeof createStore>;
export const storeKey: InjectionKey<Store> = Symbol("store");

export function useStore(): Store {
  return inject(storeKey)!;
}
