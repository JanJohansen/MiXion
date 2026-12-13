<script setup lang="ts">
import { ref } from "vue";
import { useStore } from "../store";

const { hub, pluginCalls } = useStore();
const problem = ref("");
const isRestarting = ref(false);

/** Changes when the Host starts. Null while nobody answers. */
async function startedAt(): Promise<number | null> {
  try {
    return (await (await fetch("/mixion.json", { cache: "no-store" })).json()).started;
  } catch {
    return null;
  }
}

async function restart() {
  if (!confirm("Restart MiXion? Flows and plugins stop for a moment.")) return;
  problem.value = "";
  isRestarting.value = true;
  try {
    const before = await startedAt();
    await pluginCalls.restartAll();
    for (let now = before; now === null || now === before; now = await startedAt()) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    // This page can have been changed too.
    location.reload();
  } catch (error) {
    problem.value = (error as Error).message;
    isRestarting.value = false;
  }
}
</script>

<template>
  <div class="view">
    <h1>System</h1>
    <section class="panel">
      <div>
        <h2>Restart MiXion</h2>
        <p class="dim">
          The hub, the Host and all plugins start again. Use it after an update, for example. Devices connect again by
          themselves.
        </p>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      </div>
      <button type="button" :disabled="isRestarting || hub.status !== 'online'" @click="restart">
        {{ isRestarting ? "Restarting…" : "Restart" }}
      </button>
    </section>
  </div>
</template>

<style scoped>
section {
  display: flex;
  flex-wrap: wrap;
  gap: 0.8rem 2rem;
  align-items: center;
  justify-content: space-between;
  padding: 1rem;
}
section > div {
  flex: 1 1 20rem;
}
</style>
