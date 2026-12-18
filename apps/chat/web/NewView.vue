<script setup lang="ts">
// A new conversation. The first time, an agent must be made first.
import { computed, ref, watch } from "vue";
import AgentForm from "./AgentForm.vue";
import Composer from "./Composer.vue";
import { addressOf } from "./logic";
import { latestAgent, useChat } from "./store";
import { type Ask, useVoice } from "./voice";
import VoiceButton from "./VoiceButton.vue";
import VoiceStatus from "./VoiceStatus.vue";

/** The flow that somebody wants help with. The flow editor has a link for that. */
const { flow = "" } = defineProps<{ flow?: string }>();
const { agents, manager, isOnline, objects } = useChat();
const chosen = ref(latestAgent.get());
const agent = computed(() => agents.value.find(({ id }) => id === chosen.value) ?? agents.value[0]);

const name = computed(() => objects.value.get(flow)?.descriptor.name);
const begun = computed(() => (flow && name.value ? `Help me change the flow "${name.value}" (${flow}): ` : ""));
/** Those that may make drafts of flows. Null until it is known. */
const helpers = ref<string[] | null>(null);
watch(
  () => (flow ? agents.value : []),
  async (all) => {
    if (!flow) return;
    const may = await Promise.all(
      all.map(async ({ id, object }) => {
        const value = await Promise.resolve().then(() => (object as any).port("ins.flows").get()).catch(() => "off");
        return value === "draft" ? [id] : [];
      }),
    );
    helpers.value = may.flat();
    if (!helpers.value.includes(chosen.value)) chosen.value = helpers.value[0] ?? chosen.value;
  },
  { immediate: true },
);
const cannotHelp = computed(() => agent.value && helpers.value && !helpers.value.includes(agent.value.id));

const { leave } = useVoice();
async function start(text: string, read?: (session: string) => Promise<void>) {
  if (!read) leave();
  const { id } = agent.value!;
  const { session } = await manager.value!.calls.start({ agent: id, text });
  await read?.(session);
  latestAgent.set(id);
  location.hash = addressOf("session", session);
}
const ask: Ask = (text, read) => start(text, read);
</script>

<template>
  <AgentForm v-if="isOnline && !agent" id="" is-first />
  <section v-else class="start">
    <h1>New conversation</h1>
    <label v-if="agent">
      With
      <select :value="agent.id" @change="chosen = ($event.target as HTMLSelectElement).value">
        <option v-for="{ id, descriptor } in agents" :key="id" :value="id">{{ descriptor.name }}</option>
      </select>
    </label>
    <p v-if="agent && cannotHelp" class="dim">
      {{ agent.descriptor.name }} may not change flows. Choose “See them, and make drafts” under Flows in
      <a :href="addressOf('agent', agent.id)">its settings</a>.
    </p>
    <VoiceStatus />
    <Composer v-if="agent" :key="begun" :begun :send="(text) => start(text)" :disabled="!isOnline">
      <VoiceButton :ask :disabled="!isOnline" />
    </Composer>
  </section>
</template>

<style scoped>
.start {
  display: grid;
  gap: 1rem;
  max-width: 46rem;
  margin: 25vh auto 0;
  padding: 0 1.5rem;
}
</style>
