<script setup lang="ts">
import { computed } from "vue";
import { useStore } from "../store";
import LinkLine from "./LinkLine.vue";

const { links } = useStore();
const sorted = computed(() => [...links.value.values()].sort((a, b) => a.from.localeCompare(b.from)));
</script>

<template>
  <div class="view">
    <h1>Links</h1>
    <p v-if="sorted.length === 0" class="dim">
      There are no links. Open an object, and choose “Link…” at one of its ports.
    </p>
    <div v-for="link in sorted" :key="link.id" class="panel">
      <LinkLine :link />
      <small class="dim">Made by {{ link.createdBy.device }}<template v-if="link.mandate">, in {{ link.mandate }}</template></small>
    </div>
  </div>
</template>

<style scoped>
.panel {
  display: grid;
  gap: 0.3rem;
  padding: 0.8rem 1rem;
}
</style>
