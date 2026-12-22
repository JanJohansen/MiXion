<script setup lang="ts">
// A slider, buttons or a list, for the input that people use most.
import type { Json } from "@mixion/core";
import { computed } from "vue";
import type { Settable } from "./main-controls";
import SlideBar from "./SlideBar.vue";

const { type } = defineProps<{
  type: Settable;
  value: Json | undefined;
  label: string;
  disabled: boolean;
  icon?: string;
  /** Choices are always a list, which needs less room. */
  isSmall?: boolean;
}>();
/** `done` is when a slider is let go. */
const emit = defineEmits<{ set: [value: Json]; done: [] }>();
const MOST_BUTTONS = 5;
const options = computed(() => type.options ?? []);
function choose(option: string) {
  emit("set", option);
  emit("done");
}
</script>

<template>
  <div v-if="type.type === 'enum'" class="choices" :class="{ few: !isSmall && options.length <= MOST_BUTTONS }">
    <div class="buttons" role="group" :aria-label="label">
      <button v-for="option in options" :key="option" type="button" class="touch" :aria-pressed="option === value" :disabled @click="choose(option)">
        {{ option }}
      </button>
    </div>
    <select class="touch" :value :aria-label="label" :disabled @change="choose(($event.target as HTMLSelectElement).value)">
      <option v-for="option in options" :key="option" :value="option">{{ option }}</option>
    </select>
  </div>
  <SlideBar
    v-else
    :value="value as number | null"
    :min="type.min"
    :max="type.max"
    :step="type.step ?? (type.type === 'integer' ? 1 : 'any')"
    :label
    :icon
    :disabled
    @slide="emit('set', type.type === 'integer' ? Math.round($event) : $event)"
    @done="emit('done')"
  />
</template>

<style scoped>
.choices {
  flex: 1;
  min-width: 0;
}
select {
  width: 100%;
  padding: 0 0.8rem;
}
.buttons {
  display: none;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 0.5rem;
}
/* With enough room, all of them can be seen at once. */
@container tile (width > 400px) {
  .few > .buttons {
    display: grid;
  }
  .few > select {
    display: none;
  }
}
</style>
