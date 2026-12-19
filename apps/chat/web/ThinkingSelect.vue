<script setup lang="ts">
// How much the model should think before it answers. It is only there if that can be chosen.
import { computed } from "vue";
import { nameOfLevel } from "./logic";

const { levels, usual } = defineProps<{ levels: readonly string[]; usual: string }>();
const level = defineModel<string>({ required: true });
const isGone = computed(() => level.value !== "" && !levels.includes(level.value));
</script>

<template>
  <select v-model="level">
    <option value="">{{ usual }}</option>
    <option v-for="name in levels" :key="name" :value="name">{{ nameOfLevel(name) }}</option>
    <option v-if="isGone" :value="level">{{ nameOfLevel(level) }} (not with this model)</option>
  </select>
</template>
