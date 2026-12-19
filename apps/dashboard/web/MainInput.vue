<script setup lang="ts">
// A slider or a list, for the in that people use most.
import type { Json } from "@mixion/core";
import type { Settable } from "./main-controls";

const { type } = defineProps<{ type: Settable; value: Json | undefined; label: string; disabled: boolean }>();
/** `done` is when a slider is let go. */
const emit = defineEmits<{ set: [value: Json]; done: [] }>();
const textIn = (event: Event) => (event.target as HTMLInputElement).value;
function slide(event: Event) {
  const number = Number(textIn(event));
  emit("set", type.type === "integer" ? Math.round(number) : number);
}
function choose(event: Event) {
  emit("set", textIn(event));
  emit("done");
}
</script>

<template>
  <select v-if="type.type === 'enum'" :value :aria-label="label" :disabled @change="choose">
    <option v-for="option in type.options" :key="option" :value="option">{{ option }}</option>
  </select>
  <input
    v-else
    type="range"
    :min="type.min"
    :max="type.max"
    :step="type.step ?? (type.type === 'integer' ? 1 : 'any')"
    :value="value ?? type.min"
    :aria-label="label"
    :disabled
    @input="slide"
    @change="emit('done')"
  />
</template>

<style scoped>
input,
select {
  flex: 1;
  min-width: 0;
}
input {
  accent-color: var(--kind);
}
</style>
