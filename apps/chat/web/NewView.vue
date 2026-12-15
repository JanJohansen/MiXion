<script setup lang="ts">
// A new conversation. The first time, an agent must be made first.
import { computed, ref } from "vue";
import AgentForm from "./AgentForm.vue";
import Composer from "./Composer.vue";
import { addressOf } from "./logic";
import { latestAgent, useChat } from "./store";
import { type Ask, useVoice } from "./voice";
import VoiceButton from "./VoiceButton.vue";
import VoiceStatus from "./VoiceStatus.vue";

const { agents, manager, isOnline } = useChat();
const chosen = ref(latestAgent.get());
const agent = computed(() => agents.value.find(({ id }) => id === chosen.value) ?? agents.value[0]);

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
    <VoiceStatus />
    <Composer v-if="agent" :send="(text) => start(text)" :disabled="!isOnline">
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
