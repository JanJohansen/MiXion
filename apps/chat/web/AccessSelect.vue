<script setup lang="ts">
// What an agent may do with the objects in MiXion.
import type { AccessChoice } from "./logic";

defineProps<{ hasRules: boolean; disabled?: boolean }>();
const access = defineModel<AccessChoice>({ required: true });
</script>

<template>
  <select v-model="access" :disabled>
    <option value="none">Nothing</option>
    <option value="read">Read</option>
    <option value="ask">Read, and ask before it changes something</option>
    <option value="use">Read and change</option>
    <option v-if="hasRules" value="rules">As its own access rules say</option>
  </select>
</template>
