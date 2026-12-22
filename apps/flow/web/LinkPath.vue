<script setup lang="ts">
// The line of one link, with the colour of its kind. It is stronger while the value that it carries is on.
import type { Json } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import { colorOf, type PortKind } from "./logic";
import { useStore, valuePort } from "./store";

const props = defineProps<{
  path: string;
  label: string;
  /** Of the output that it begins at. */
  kind: PortKind | undefined;
  /** Where the value comes from, if the flow runs. */
  source: { object: RemoteObject; port: string } | undefined;
  isSelected: boolean;
  isOverridden: boolean;
  problem: string | undefined;
}>();
defineEmits<{ select: [event: PointerEvent | KeyboardEvent] }>();

const store = useStore();
const { value } = useValue<Json>(
  () =>
    props.source?.port.startsWith("outs.")
      ? valuePort(store, props.source.object, props.source.port)
      : undefined,
  { maxHz: 10 },
);
</script>

<template>
  <g
    role="button"
    tabindex="0"
    :aria-label="label"
    :class="{ on: value === true, selected: isSelected, overridden: isOverridden, wrong: problem }"
    :data-kind="kind"
    :style="{ '--port': colorOf(kind) }"
    @pointerdown.stop="$emit('select', $event)"
    @keydown.enter="$emit('select', $event)"
  >
    <title>{{ problem ?? (isOverridden ? `${label} (set by hand until the next value)` : label) }}</title>
    <path :d="path" class="area" />
    <path :d="path" class="line" />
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
.on .line {
  stroke-width: 3.5;
  opacity: 1;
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
