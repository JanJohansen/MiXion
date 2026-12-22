// The objects that the chat app uses. It does not know which harness type or model provider they are from.

import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import { useLists } from "@mixion/ui/lists";
import { computed, shallowRef } from "vue";
import { aboutModel, type Model } from "./logic";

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
    /** A harness type is offered by a plugin, which runs then. */
    harnessTypes: computed(() =>
      [...offers.value.values()]
        .filter(({ type }) => type !== "Harness@1" && isA(type, "Harness@1"))
        .map(({ type, label }) => ({ name: type.slice(0, type.lastIndexOf("@")), label, usesTools: types.value.get(type)?.tags.includes("tools") ?? false }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    ),
    providers: ofType("ModelProvider@1"),
    instructions: ofType("Instructions@1"),
    skills: ofType("Skill@1"),
    mcpClients: ofType("McpClient@1"),
    /** The plugin for them runs. */
    hasMcpClients: computed(() => [...offers.value.values()].some(({ type }) => type === "McpClient@1")),
    /** Only somebody with the permission `code` can see it. */
    functions: computed(
      () =>
        functions.value.find(({ descriptor }) => descriptor.online)?.object as RemoteObject<DefinitionOf<"Functions@1">> | undefined,
    ),
    /** Makes new ones. */
    files: computed(() => files.value[0]?.object as RemoteObject<DefinitionOf<"AgentFiles@1">> | undefined),
  };
}

/** What the chosen model can do, while its server runs. */
export function useModel(chosen: () => Model | null | undefined) {
  const { objects } = useLists();
  const provider = computed(() => objects.value.get(chosen()?.provider ?? "")?.object as RemoteObject<DefinitionOf<"ModelProvider@1">> | undefined);
  const { value: models } = useValue(() => provider.value?.outs.models);
  return computed(() => aboutModel(models.value, chosen()?.name));
}

/** Whether the type of an object has a port. The page can be newer than the programs behind it. */
export function useHas(id: () => string | null | undefined) {
  const { objects, types } = useLists();
  return (kind: "ins" | "outs" | "calls", name: string): boolean => {
    const type = types.value.get(objects.value.get(id() ?? "")?.descriptor.type ?? "");
    return type !== undefined && Object.hasOwn(type[kind], name);
  };
}

/** What an agent says about its sessions. */
export function useAgent(id: () => string | null | undefined) {
  const { objects } = useLists();
  const has = useHas(id);
  const agent = computed(() => objects.value.get(id() ?? "")?.object as RemoteObject<DefinitionOf<"Agent@1">> | undefined);
  return {
    model: useValue(() => agent.value?.ins.languageModel).value,
    thinking: useValue(() => (has("ins", "thinking") ? agent.value?.ins.thinking : undefined)).value,
    readAloud: useValue(() => (has("ins", "readAloud") ? agent.value?.ins.readAloud : undefined)).value,
  };
}

/** The token of an MCP client that was just made. It is told only once, so it is shown until the page is left. */
export const madeToken = shallowRef<{ client: string; token: string } | null>(null);

const LATEST = "mixion-chat-agent";
/** The agent that was used last in this browser. */
export const latestAgent = {
  get: () => localStorage.getItem(LATEST) ?? "",
  set: (id: string) => localStorage.setItem(LATEST, id),
};
