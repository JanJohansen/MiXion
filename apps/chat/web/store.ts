// The objects that the chat app uses. It does not know which harness or model server they are from.

import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useLists } from "@mixion/ui/lists";
import { computed, shallowRef } from "vue";

export function useChat() {
  const { objects, types, links, offers, isA } = useLists();
  const ofType = (type: string) =>
    computed(() =>
      [...objects.value.values()]
        .filter(({ descriptor }) => isA(descriptor.type, type))
        .map((item) => ({ id: item.descriptor.id, ...item }))
        .sort((a, b) => a.descriptor.name.localeCompare(b.descriptor.name)),
    );
  const managers = ofType("SessionManager@1");
  const agents = ofType("Agent@1");
  const files = ofType("AgentFiles@1");
  const functions = ofType("Functions@1");
  return {
    objects,
    types,
    links,
    manager: computed(
      () => managers.value[0]?.object as RemoteObject<DefinitionOf<"SessionManager@1">> | undefined,
    ),
    isOnline: computed(() => managers.value[0]?.descriptor.online ?? false),
    /** Those in flows are changed there, and are used there. */
    agents: computed(() => agents.value.filter(({ descriptor }) => !descriptor.internal)),
    harnesses: ofType("Harness@1"),
    providers: ofType("ModelProvider@1"),
    instructions: ofType("Instructions@1"),
    skills: ofType("Skill@1"),
    outsideAgents: ofType("OutsideAgent@1"),
    /** The plugin for them runs. */
    hasOutside: computed(() => [...offers.value.values()].some(({ type }) => type === "OutsideAgent@1")),
    /** Only somebody with the permission `code` can see it. */
    functions: computed(
      () =>
        functions.value.find(({ descriptor }) => descriptor.online)?.object as RemoteObject<DefinitionOf<"Functions@1">> | undefined,
    ),
    /** Makes new ones. */
    files: computed(() => files.value[0]?.object as RemoteObject<DefinitionOf<"AgentFiles@1">> | undefined),
  };
}

/** The token of an outside agent that was just made. It is told only once, so it is shown until the page is left. */
export const madeToken = shallowRef<{ agent: string; token: string } | null>(null);

const LATEST = "mixion-chat-agent";
/** The agent that was used last in this browser. */
export const latestAgent = {
  get: () => localStorage.getItem(LATEST) ?? "",
  set: (id: string) => localStorage.setItem(LATEST, id),
};
