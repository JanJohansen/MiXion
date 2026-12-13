<script setup lang="ts">
import { ApprovalGate, useDiscover, useStatus } from "@mixion/sdk/vue";
import CounterCard from "./CounterCard.vue";

const status = useStatus();
const counters = useDiscover("example.Counter@1");
</script>

<template>
  <ApprovalGate>
    <main>
      <h1>Example</h1>
      <p v-if="status !== 'online'">Connecting to the hub…</p>
      <p v-else-if="counters.length === 0">There are no counters.</p>
      <CounterCard v-for="{ id, object, descriptor } in counters" :key="id" :object :descriptor />
    </main>
  </ApprovalGate>
</template>

<style>
:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
  line-height: 1.5;
}
main {
  max-width: 40rem;
  margin: 3rem auto;
  padding: 0 1rem;
}
</style>
