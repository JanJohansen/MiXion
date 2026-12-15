<script setup lang="ts">
// What an agent may do with everything in MiXion.
import type { Things } from "./logic";

defineProps<{ hasRules: boolean; disabled?: boolean }>();
const things = defineModel<Things>({ required: true });
</script>

<template>
  <select v-model="things" :disabled>
    <option value="none">Nothing</option>
    <option value="read">Read</option>
    <option value="ask">Read, and ask before it changes something</option>
    <option value="use">Read and change</option>
    <option v-if="hasRules" value="rules">As its own rules say</option>
  </select>
</template>
