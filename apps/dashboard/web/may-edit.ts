// Whether whoever looks at the page may change what an object is (DESIGN 12.3). The hub decides, and
// this only hides what it would refuse.

import { matchesPattern } from "@mixion/core";
import { useHub } from "@mixion/sdk/vue";
import { computed, onScopeDispose, shallowRef } from "vue";

export function useMayEdit(lineage: () => readonly string[] | undefined) {
  const hub = useHub();
  const permissions = shallowRef(hub.permissions);
  onScopeDispose(hub.onStatus(() => (permissions.value = hub.permissions)));
  return computed(() => {
    const { edit } = permissions.value;
    // A hub from before has no such permission, and decides itself.
    return !edit || (lineage() ?? []).some((type) => edit.some((pattern) => matchesPattern(pattern, type)));
  });
}
