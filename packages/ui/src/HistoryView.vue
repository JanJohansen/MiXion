<script setup lang="ts">
// The history of one port: a graph if it has numbers or is on and off, and a list of the rest.
import type { Entry, PortType } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import { isGap, type Item, loadHistory } from "@mixion/sdk";
import { addItem } from "./history";
import HistoryGraph from "./HistoryGraph.vue";
import { isMoment } from "./recording";
import { formatNumber, formatTime } from "./text";
import ValueView from "./ValueView.vue";

const props = defineProps<{ object: RemoteObject; port: string; type: PortType }>();

const HOUR = 3600_000;
const PERIODS = [
  { name: "10 minutes", length: HOUR / 6 },
  { name: "Hour", length: HOUR },
  { name: "Day", length: 24 * HOUR },
  { name: "Week", length: 7 * 24 * HOUR },
  { name: "Month", length: 30 * 24 * HOUR },
  { name: "Year", length: 365 * 24 * HOUR },
];
const LISTED = 200;

const length = ref(24 * HOUR);
/** The end of the period, or null for now. */
const end = ref<number | null>(null);
const now = ref(Date.now());
const known = shallowRef<Item[]>([]);
/** A gap at the end lasts until something comes. */
const items = computed<Item[]>(() => {
  const latest = known.value.at(-1);
  if (end.value !== null || !latest || !isGap(latest)) return known.value;
  return [...known.value.slice(0, -1), { ...latest, to: Math.max(latest.from, now.value) }];
});
const since = ref<number | null>(null);
const isLoading = ref(true);
const problem = ref("");
/** Whoever has the history may be away for a moment. */
const attempt = ref(0);
const isEvent = computed(() => isMoment(props.port, props.type));
const to = computed(() => {
  const latest = items.value.at(-1);
  return end.value ?? Math.max(now.value, latest && !isGap(latest) ? latest.time : 0);
});
const from = computed(() => to.value - length.value);

const handle = computed(() => props.object.port(props.port as `outs.${string}`));
watch(
  [handle, length, end, attempt],
  async ([port], _, onCleanup) => {
    let isStopped = false;
    let stop = () => {};
    onCleanup(() => {
      isStopped = true;
      stop();
    });
    isLoading.value = true;
    const isLive = end.value === null;
    now.value = Date.now();
    const arrived: Entry[] = [];
    let isHeld = true;
    if (isLive) {
      // It listens while it reads, so that nothing is lost in between.
      const onLost = () => {
        const latest = known.value.at(-1);
        const isOver = isHeld || !latest || isGap(latest);
        if (!isOver) known.value = [...known.value, { gap: true, from: Date.now(), to: Date.now() }];
      };
      const onEntry = (entry: Entry) => {
        if (isHeld) arrived.push(entry);
        else known.value = addItem(known.value, entry);
      };
      stop =
        props.type.type === "records"
          ? port.listen((value, { run, seq, time }) => onEntry({ run, seq, time, value }), { onClose: onLost })
          : port.subscribe((value, { run, seq, time, stale }) => {
              if (seq === 0) return;
              if (stale) onLost();
              else onEntry({ run, seq, time, value });
            });
    }
    try {
      const until = isLive ? now.value + HOUR : to.value;
      const loaded = await loadHistory(port, from.value, until, { isStopped: () => isStopped });
      if (isStopped) return;
      known.value = arrived.reduce(addItem, loaded.items);
      since.value = loaded.since;
      problem.value = "";
    } catch (error) {
      if (isStopped) return;
      const { code, message } = error as { code?: string; message: string };
      problem.value = code === "no_history" ? "There is no history yet." : message;
      known.value = [];
    } finally {
      isHeld = false;
      if (!isStopped) isLoading.value = false;
    }
  },
  { immediate: true },
);
const clock = setInterval(() => {
  now.value = Date.now();
  if (problem.value && !isLoading.value) attempt.value++;
}, 2000);
onScopeDispose(() => clearInterval(clock));

const move = (by: number) => {
  const next = to.value + by * length.value;
  end.value = next >= Date.now() ? null : next;
};
const choose = (chosen: number) => {
  length.value = chosen;
  end.value = null;
};

const entries = computed(() => items.value.filter((item): item is Entry => !isGap(item)));
const isGraph = computed(
  () =>
    !isEvent.value &&
    props.type.type !== "time" &&
    entries.value.length > 0 &&
    entries.value.every(({ value }) => value === null || typeof value === "number" || typeof value === "boolean") &&
    entries.value.some(({ value }) => value !== null),
);
const listed = computed(() => {
  const inPeriod = items.value.filter((item) => (isGap(item) ? item.to > from.value : !isEvent.value || item.time >= from.value));
  return inPeriod.slice(-LISTED).reverse();
});
const summary = computed(() => {
  if (!isGraph.value) return "";
  const numbers = entries.value.flatMap(({ value }) => (typeof value === "number" ? [value] : []));
  if (numbers.length === 0) return "";
  const unit = "unit" in props.type && props.type.unit ? ` ${props.type.unit}` : "";
  const [low, high] = numbers.reduce(([low, high], value) => [Math.min(low, value), Math.max(high, value)], [Infinity, -Infinity]);
  return `Lowest ${formatNumber(low)}${unit}, highest ${formatNumber(high)}${unit}`;
});
const rangeText = computed(() => `${formatTime(from.value)} – ${end.value === null ? "now" : formatTime(to.value)}`);
</script>

<template>
  <div class="history">
    <div class="bar" role="group" aria-label="Period">
      <button
        v-for="period in PERIODS"
        :key="period.name"
        type="button"
        :aria-pressed="length === period.length"
        @click="choose(period.length)"
      >
        {{ period.name }}
      </button>
      <button type="button" aria-label="Earlier" @click="move(-1)">‹</button>
      <button type="button" aria-label="Later" :disabled="end === null" @click="move(1)">›</button>
      <small class="dim">{{ rangeText }}</small>
    </div>
    <p v-if="problem" class="dim" role="status">{{ problem }}</p>
    <div v-else :class="{ loading: isLoading }" :aria-busy="isLoading">
      <p v-if="since" class="dim small">
        There are too many values to show, so this begins at {{ formatTime(since) }}. Choose a shorter period to see the rest.
      </p>
      <HistoryGraph v-if="isGraph" class="graph" :items :from :to :type :label="`History of ${port}. ${summary}`" />
      <p v-if="summary" class="dim small">{{ summary }}</p>
      <p v-if="!isLoading && listed.length === 0" class="dim">
        {{ isEvent ? "Nothing happened in this period." : "Nothing was recorded in this period." }}
      </p>
      <component :is="isGraph ? 'details' : 'div'" v-else>
        <summary v-if="isGraph">Show as a list</summary>
        <ol>
          <li v-for="(item, index) in listed" :key="index">
            <template v-if="isGap(item)">
              <time class="dim">{{ formatTime(Math.max(item.from, from)) }}</time>
              <span class="dim">Not recorded until {{ formatTime(item.to) }}</span>
            </template>
            <template v-else>
              <time class="dim">{{ formatTime(item.time) }}</time>
              <ValueView v-if="type.type === 'records'" :type="type.items as PortType" :value="item.value" />
              <ValueView v-else-if="!isEvent || Object.keys(item.value ?? {}).length > 0" :type :value="item.value" />
              <span v-else>happened</span>
            </template>
          </li>
        </ol>
        <p v-if="items.length > LISTED" class="dim small">Only the latest {{ LISTED }} are in the list.</p>
      </component>
    </div>
  </div>
</template>

<style scoped>
.history {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.75rem;
  min-width: 0;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  align-items: center;
}
.bar [aria-pressed="true"] {
  background: var(--accent-back);
  border-color: var(--accent);
}
.bar small {
  margin-left: 0.4rem;
}
.graph {
  margin-top: 0.9rem;
}
.loading {
  opacity: 0.5;
}
.small {
  font-size: 0.85rem;
}
summary {
  cursor: pointer;
  color: var(--dim);
}
ol {
  max-height: 20rem;
  margin: 0.4rem 0 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}
li {
  display: flex;
  gap: 1rem;
  align-items: baseline;
}
time {
  flex: none;
  min-width: 10.5rem;
  font-variant-numeric: tabular-nums;
}
</style>
