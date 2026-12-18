<script setup lang="ts">
// Numbers, or on and off, over time. Nothing is drawn where nothing was recorded.
import type { PortType } from "@mixion/core";
import { computed, onMounted, onScopeDispose, ref } from "vue";
import { isGap, type Item } from "@mixion/sdk";
import { itemAt, pathOf, spansOf, timeTicks, valueTicks } from "./history";
import { formatNumber, shortText } from "./text";

const props = defineProps<{ items: Item[]; from: number; to: number; type: PortType; label: string }>();

const box = ref<HTMLElement>();
const width = ref(640);
const observer = new ResizeObserver(([entry]) => (width.value = Math.max(240, entry!.contentRect.width)));
onMounted(() => observer.observe(box.value!));
onScopeDispose(() => observer.disconnect());

const TOP = 10;
const BOTTOM = 24;
const RIGHT = 12;
const isSwitch = computed(() => {
  const first = props.items.find((item) => !isGap(item));
  return first !== undefined && !isGap(first) && typeof first.value === "boolean";
});
const height = computed(() => (isSwitch.value ? 100 : 230));
const unit = computed(() => ("unit" in props.type && props.type.unit ? props.type.unit : ""));

const spans = computed(() => spansOf(props.items, props.from, props.to));
const ticks = computed(() => {
  if (isSwitch.value) return [0, 1];
  let [low, high] = [Infinity, -Infinity];
  for (const { value } of spans.value) [low, high] = [Math.min(low, value), Math.max(high, value)];
  return low <= high ? valueTicks(low, high) : [0, 1];
});
const tickText = (value: number) => (isSwitch.value ? (value ? "on" : "off") : formatNumber(value));
const left = computed(() => 14 + 7.5 * Math.max(...ticks.value.map((tick) => tickText(tick).length)));

const scale = computed(() => {
  const { from, to } = props;
  const [low, high] = [ticks.value[0]!, ticks.value.at(-1)!];
  const inner = width.value - left.value - RIGHT;
  const tall = height.value - TOP - BOTTOM;
  return {
    x: (time: number) => left.value + ((time - from) / (to - from)) * inner,
    y: (value: number) => TOP + (1 - (value - low) / (high - low)) * tall,
    time: (x: number) => from + ((x - left.value) / inner) * (to - from),
  };
});
const line = computed(() => pathOf(spans.value, scale.value));
const gaps = computed(() =>
  props.items.filter(isGap).flatMap((gap) => {
    const [start, end] = [Math.max(gap.from, props.from), Math.min(gap.to, props.to)];
    return end > start ? [{ x: scale.value.x(start), width: scale.value.x(end) - scale.value.x(start) }] : [];
  }),
);
const times = computed(() =>
  timeTicks(props.from, props.to, Math.floor(width.value / 85)).filter(
    // The text must not be cut off at the edge.
    ({ time }) => scale.value.x(time) < width.value - 28,
  ),
);

// --- What the pointer is at ---

const pointed = ref<number | null>(null);
const shown = computed(() => {
  const { value: time } = pointed;
  if (time === null) return null;
  const item = itemAt(props.items, time);
  if (!item) return null;
  const at = isGap(item) ? time : Math.max(item.time, props.from);
  return {
    x: scale.value.x(at),
    y: isGap(item) ? null : scale.value.y(Number(item.value)),
    value: isGap(item) ? "Not recorded" : shortText(props.type, item.value),
    time: isGap(item)
      ? `${new Date(item.from).toLocaleString()} – ${new Date(item.to).toLocaleString()}`
      : new Date(item.time).toLocaleString(),
  };
});
function point(event: PointerEvent) {
  const bounds = box.value!.getBoundingClientRect();
  const time = scale.value.time(event.clientX - bounds.left);
  pointed.value = Math.min(props.to, Math.max(props.from, time));
}
/** The keys go from one entry to the next. */
function step(by: number) {
  const { items, to } = props;
  const item = itemAt(items, pointed.value ?? to);
  const index = Math.min(items.length - 1, Math.max(0, (item ? items.indexOf(item) : 0) + (pointed.value === null ? 0 : by)));
  const next = items[index];
  if (next) pointed.value = Math.max(props.from, isGap(next) ? next.from : next.time);
}
</script>

<template>
  <div ref="box" class="box">
    <svg
      :width
      :height
      :viewBox="`0 0 ${width} ${height}`"
      role="img"
      :aria-label="label"
      tabindex="0"
      @pointermove="point"
      @pointerdown="point"
      @pointerleave="pointed = null"
      @blur="pointed = null"
      @keydown.left.prevent="step(-1)"
      @keydown.right.prevent="step(1)"
    >
      <rect v-for="(gap, index) in gaps" :key="index" class="gap" :x="gap.x" :y="TOP" :width="gap.width" :height="height - TOP - BOTTOM" />
      <g v-for="tick in ticks" :key="tick">
        <line class="grid" :x1="left" :x2="width - RIGHT" :y1="scale.y(tick)" :y2="scale.y(tick)" />
        <text :x="left - 8" :y="scale.y(tick) + 4" text-anchor="end">{{ tickText(tick) }}</text>
      </g>
      <text v-for="tick in times" :key="tick.time" :x="scale.x(tick.time)" :y="height - 6" text-anchor="middle">
        {{ tick.text }}
      </text>
      <path class="line" :d="line" />
      <template v-if="shown">
        <line class="cross" :x1="shown.x" :x2="shown.x" :y1="TOP" :y2="height - BOTTOM" />
        <circle v-if="shown.y !== null" class="dot" :cx="shown.x" :cy="shown.y" r="4.5" />
      </template>
    </svg>
    <p v-if="unit" class="unit dim">{{ unit }}</p>
    <p
      v-if="shown"
      class="tip panel"
      role="status"
      :style="shown.x > width / 2 ? { right: `${width - shown.x + 10}px` } : { left: `${shown.x + 10}px` }"
    >
      <b>{{ shown.value }}</b>
      <small class="dim">{{ shown.time }}</small>
    </p>
  </div>
</template>

<style scoped>
.box {
  position: relative;
  min-width: 0;
}
svg {
  display: block;
  touch-action: pan-y;
}
text {
  fill: var(--dim);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.grid {
  stroke: var(--line);
}
.gap {
  fill: var(--line);
  opacity: 0.45;
}
.line {
  fill: none;
  stroke: var(--accent);
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.cross {
  stroke: var(--dim);
}
.dot {
  fill: var(--accent);
  stroke: var(--panel);
  stroke-width: 2;
}
.unit {
  position: absolute;
  top: -0.9rem;
  left: 0;
  font-size: 0.75rem;
}
.tip {
  position: absolute;
  top: 0.4rem;
  display: grid;
  padding: 0.3rem 0.6rem;
  pointer-events: none;
  white-space: nowrap;
}
</style>
