<script setup lang="ts">
// The line of one link, with the look of its kind. The value that it carries makes no difference.
import { colorOf, type PortKind } from "./logic";

defineProps<{
  path: string;
  label: string;
  /** Of the output that it begins at. */
  kind: PortKind | undefined;
  isSelected: boolean;
  isOverridden: boolean;
  problem: string | undefined;
}>();
defineEmits<{ select: [event: PointerEvent | KeyboardEvent] }>();
</script>

<template>
  <g
    role="button"
    tabindex="0"
    :aria-label="label"
    :class="{ selected: isSelected, overridden: isOverridden, wrong: problem }"
    :data-kind="kind"
    :style="{ '--port': colorOf(kind) }"
    @pointerdown.stop="$emit('select', $event)"
    @keydown.enter="$emit('select', $event)"
  >
    <title>{{ problem ?? (isOverridden ? `${label} (set by hand until the next value)` : label) }}</title>
    <path :d="path" class="area" />
    <path :d="path" class="line" />
    <path v-if="kind === 'call'" :d="path" class="gap" />
  </g>
</template>

<style scoped>
path {
  fill: none;
}
g {
  cursor: pointer;
  outline: none;
}
.area {
  stroke: transparent;
  stroke-width: 16;
}
.line {
  stroke: var(--port);
  stroke-width: 2;
  opacity: 0.75;
  pointer-events: none;
}
[data-kind="event"] .line {
  stroke-dasharray: 6 4;
}
[data-kind="stream"] .line {
  stroke-width: 5;
}
/* A double line: a wide one, with the colour of the background in the middle. */
[data-kind="call"] .line {
  stroke-width: 6;
}
.gap {
  stroke: var(--back);
  stroke-width: 2.5;
  pointer-events: none;
}
.overridden .line {
  stroke-dasharray: 0.1 6;
  stroke-linecap: round;
}
.wrong .line {
  stroke: var(--bad);
}
g:hover .line,
g:focus-visible .line,
.selected .line {
  opacity: 1;
}
g:hover .area,
g:focus-visible .area {
  stroke: var(--accent-subtle);
}
.selected .area {
  stroke: var(--accent-border);
}
</style>
