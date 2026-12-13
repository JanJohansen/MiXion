<script setup lang="ts">
// Shows a value of any type.
import type { Json, PortType } from "@mixion/core";
import { computed } from "vue";
import { describeType, formatNumber, formatTime } from "../logic";
import { routeTo } from "../route";
import { useStore } from "../store";

const props = defineProps<{ type: PortType; value: Json | undefined }>();

const { objects } = useStore();
const kind = computed(() => props.type.type);
const number = computed(() => {
  const { type, value } = props;
  if ((type.type !== "number" && type.type !== "integer") || typeof value !== "number") return null;
  const { min, max, unit } = type;
  const share = min !== undefined && max !== undefined ? ((value - min) / (max - min)) * 100 : null;
  return { text: formatNumber(value) + (unit ? ` ${unit}` : ""), share };
});
const entries = computed(() => {
  const { type, value } = props;
  if (typeof value !== "object" || value === null) return [];
  if (type.type === "struct") {
    return Object.entries(type.fields).map(([key, field]) => ({
      key: field.label ?? key,
      type: field as PortType,
      value: (value as Record<string, Json>)[key] ?? field.default,
    }));
  }
  if (type.type !== "list" && type.type !== "map") return [];
  return Object.entries(value).map(([key, item]) => ({ key, type: type.items as PortType, value: item }));
});
const MANY = 8;
</script>

<template>
  <span v-if="value === null || value === undefined" class="dim" :title="describeType(type)">not set</span>
  <span v-else-if="kind === 'boolean'" class="boolean" :class="{ yes: value }">{{ value ? "on" : "off" }}</span>
  <span v-else-if="number" class="number">
    <span v-if="number.share !== null" class="meter" aria-hidden="true">
      <span :style="{ width: `${number.share}%` }" />
    </span>
    {{ number.text }}
  </span>
  <time v-else-if="kind === 'time'">{{ formatTime(value as number) }}</time>
  <span v-else-if="kind === 'color'" class="color">
    <i :style="{ background: String(value) }" /> {{ value }}
  </span>
  <a v-else-if="kind === 'ref'" :href="routeTo('object', String(value))">
    {{ objects.get(String(value))?.descriptor.name ?? value }}
  </a>
  <template v-else-if="kind === 'struct' || kind === 'list' || kind === 'map'">
    <span v-if="entries.length === 0" class="dim">empty</span>
    <details v-else :class="{ plain: kind === 'struct' }" :open="kind === 'struct' || entries.length <= MANY">
      <summary>{{ entries.length === 1 ? "1 entry" : `${entries.length} entries` }}</summary>
      <dl>
        <template v-for="entry in entries" :key="entry.key">
          <dt>{{ entry.key }}</dt>
          <dd><ValueView :type="entry.type" :value="entry.value" /></dd>
        </template>
      </dl>
    </details>
  </template>
  <span v-else-if="typeof value === 'string'" class="text">{{ value || "(empty)" }}</span>
  <pre v-else>{{ JSON.stringify(value, null, 2) }}</pre>
</template>

<style scoped>
.boolean::before {
  content: "";
  display: inline-block;
  width: 0.6em;
  height: 0.6em;
  margin-right: 0.45em;
  border-radius: 50%;
  border: 1px solid var(--dim);
}
.boolean.yes::before {
  background: var(--good);
  border-color: var(--good);
}
.number {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.meter {
  display: inline-block;
  width: 6rem;
  height: 0.4rem;
  margin-right: 0.5rem;
  vertical-align: middle;
  border-radius: 1rem;
  background: var(--line);
  overflow: hidden;
}
.meter span {
  display: block;
  height: 100%;
  background: var(--accent);
}
.color i {
  display: inline-block;
  width: 1em;
  height: 1em;
  vertical-align: -0.15em;
  border-radius: 0.2em;
  border: 1px solid var(--line);
}
.text {
  overflow-wrap: anywhere;
}
.plain > summary {
  display: none;
}
summary {
  cursor: pointer;
  color: var(--dim);
}
dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.15rem 1rem;
  margin: 0.25rem 0 0;
}
dt {
  color: var(--dim);
}
dd {
  margin: 0;
  min-width: 0;
}
pre {
  margin: 0;
  white-space: pre-wrap;
}
</style>
