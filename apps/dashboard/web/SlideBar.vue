<script setup lang="ts">
// A slider that is as high as a finger, and filled up to its value.
import Icon from "@mixion/ui/Icon.vue";
import { computed } from "vue";

const { value, min = 0, max = 100, step = 1 } = defineProps<{
  value: number | null | undefined;
  min?: number;
  max?: number;
  step?: number | "any";
  label: string;
  icon?: string;
  disabled?: boolean;
  /** From warm to cold, and not filled. */
  isWarmth?: boolean;
  /** Nobody has chosen this value. */
  isUnset?: boolean;
}>();
const emit = defineEmits<{ slide: [value: number]; done: [] }>();
const part = computed(() => Math.min(1, Math.max(0, ((value ?? min) - min) / (max - min || 1))));
</script>

<template>
  <span class="bar" :class="{ warmth: isWarmth, unset: isUnset, empty: part === 0, low: part > 0 && part < 0.15, near: part > 0 && part < 0.3 }">
    <Icon v-if="icon" :name="icon" />
    <input
      type="range"
      :min
      :max
      :step
      :value="value ?? min"
      :aria-label="label"
      :disabled
      :style="{ '--part': part }"
      @input="emit('slide', Number(($event.target as HTMLInputElement).value))"
      @change="emit('done')"
    />
  </span>
</template>

<style scoped>
.bar {
  --knob: 26px;
  --grip: var(--on-fill);
  position: relative;
  display: block;
  flex: 1;
  min-width: 0;
  height: var(--high, 3rem);
  container-type: inline-size;
}
.icon {
  --icon: 1.4rem;
  position: absolute;
  top: calc(50% - 0.7rem);
  left: 0.85rem;
  z-index: 1;
  color: var(--on-fill);
  pointer-events: none;
}
.empty .icon {
  color: var(--dim);
}
/* The grip is where the icon would be. */
.low:not(.warmth) .icon {
  display: none;
}
@container (max-width: 12rem) {
  .near:not(.warmth) .icon {
    display: none;
  }
}
input {
  display: block;
  width: 100%;
  height: 100%;
  margin: 0;
  border-radius: 0.95rem;
  appearance: none;
  background: linear-gradient(to right, var(--fill) calc(var(--knob) + var(--part) * (100% - var(--knob))), transparent 0) var(--track);
  cursor: pointer;
  /* A finger that moves up or down scrolls the page. */
  touch-action: pan-y;
}
.empty input {
  --grip: transparent;
  background: var(--track);
}
input::-webkit-slider-thumb {
  width: var(--knob);
  height: var(--high, 3rem);
  appearance: none;
  background: linear-gradient(var(--grip) 0 0) center / var(--grip-size, 4px 20px) no-repeat;
  opacity: 0.65;
}
input::-moz-range-thumb {
  width: var(--knob);
  height: var(--high, 3rem);
  border: 0;
  border-radius: 0;
  background: linear-gradient(var(--grip) 0 0) center / var(--grip-size, 4px 20px) no-repeat;
  opacity: 0.65;
}
.warmth input {
  --grip: #221803;
  --grip-size: 6px 32px;
  background: linear-gradient(to right, #ffb253, #ffe0b5 48%, #f4f3f4 68%, #c9dcff);
}
.warmth .icon {
  color: #3a2a10;
}
.unset input {
  opacity: 0.6;
}
</style>
