<script setup lang="ts">
import { useRestart } from "../restart";
import { useStore } from "../store";
import OtherDevices from "./OtherDevices.vue";

const { hub, needsRestart } = useStore();
const { problem, isRestarting, restart } = useRestart();
</script>

<template>
  <div class="view">
    <h1>System</h1>
    <section class="panel restart">
      <div>
        <h2>Restart MiXion</h2>
        <p class="dim">
          The hub, the Host and all plugins start again. Use it after an update, for example. Clients connect again by
          themselves.
        </p>
        <p v-if="needsRestart" class="warn">There is a new version, which is used when MiXion has been restarted.</p>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      </div>
      <button type="button" :disabled="isRestarting || hub.status !== 'online'" @click="restart">
        {{ isRestarting ? "Restarting…" : "Restart" }}
      </button>
    </section>
    <OtherDevices />
  </div>
</template>

<style scoped>
/* Not all sections, since that would also reach the one in OtherDevices. */
.restart {
  display: flex;
  flex-wrap: wrap;
  gap: 0.8rem 2rem;
  align-items: center;
  justify-content: space-between;
  padding: 1rem;
}
.warn {
  color: var(--warn);
}
.restart > div {
  flex: 1 1 20rem;
}
</style>
