<script setup lang="ts">
// A new conversation. The first time, an agent must be made first.
import { computed, ref } from "vue";
import AgentForm from "./AgentForm.vue";
import Composer from "./Composer.vue";
import { addressOf } from "./logic";
import { latestAgent, useChat } from "./store";

const { agents, manager, isOnline } = useChat();
const chosen = ref(latestAgent.get());
const agent = computed(() => agents.value.find(({ id }) => id === chosen.value) ?? agents.value[0]);

async function start(text: string) {
  const { id } = agent.value!;
  const { session } = await manager.value!.calls.start({ agent: id, text });
  latestAgent.set(id);
  location.hash = addressOf("session", session);
}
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
    <Composer v-if="agent" :send="start" :disabled="!isOnline" />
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
