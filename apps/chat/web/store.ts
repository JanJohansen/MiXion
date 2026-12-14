// The objects that the chat app uses. It does not know which harness or model server they are from.

import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useLists } from "@mixion/ui/lists";
import { computed } from "vue";

export function useChat() {
  const { objects, types, isA } = useLists();
  const ofType = (type: string) =>
    computed(() =>
      [...objects.value.values()]
        .filter(({ descriptor }) => isA(descriptor.type, type))
        .map((item) => ({ id: item.descriptor.id, ...item }))
        .sort((a, b) => a.descriptor.name.localeCompare(b.descriptor.name)),
    );
  const managers = ofType("SessionManager@1");
  const agents = ofType("Agent@1");
  return {
    objects,
    types,
    manager: computed(
      () => managers.value[0]?.object as RemoteObject<DefinitionOf<"SessionManager@1">> | undefined,
    ),
    isOnline: computed(() => managers.value[0]?.descriptor.online ?? false),
    /** Those in flows are changed there, and are used there. */
    agents: computed(() => agents.value.filter(({ descriptor }) => !descriptor.internal)),
    harnesses: ofType("Harness@1"),
    providers: ofType("ModelProvider@1"),
  };
}

const LATEST = "mixion-chat-agent";
/** The agent that was used last in this browser. */
export const latestAgent = {
  get: () => localStorage.getItem(LATEST) ?? "",
  set: (id: string) => localStorage.setItem(LATEST, id),
};
