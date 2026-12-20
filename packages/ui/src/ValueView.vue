<script setup lang="ts">
// Shows a value of any type (DESIGN 5.1, 14.18).
import type { Json, PortType } from "@mixion/core";
import { computed, ref } from "vue";
import Icon from "./Icon.vue";
import { useLists } from "./lists";
import { describeType, formatNumber, formatTime } from "./text";

const props = defineProps<{ type: PortType; value: Json | undefined }>();

const { objects, urlOf } = useLists();
const kind = computed(() => props.type.type);
const number = computed(() => {
  const { type, value } = props;
  if ((type.type !== "number" && type.type !== "integer") || typeof value !== "number") return null;
  const { min, max, unit } = type;
  const share = min !== undefined && max !== undefined ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : null;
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
const MANY = 12;
/** Maps/lists of structs (such as hub/devices) render as scannable expandable rows. */
const isStructCollection = computed(
  () => (kind.value === "map" || kind.value === "list") && "items" in props.type && props.type.items.type === "struct",
);
const isBoxOpen = ref<boolean | null>(null);
const boxExpanded = computed(() => isBoxOpen.value ?? entries.value.length <= MANY);
const expandedRows = ref<Set<string>>(new Set());
function toggleRow(key: string) {
  const next = new Set(expandedRows.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  expandedRows.value = next;
}
function onlineOf(value: Json | undefined): boolean | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return typeof value.online === "boolean" ? value.online : null;
}
function summaryOf(type: PortType, value: Json | undefined): string {
  if (type.type !== "struct" || typeof value !== "object" || value === null || Array.isArray(value)) return "";
  const record = value as Record<string, Json>;
  const parts: string[] = [];
  for (const [fieldKey, field] of Object.entries(type.fields)) {
    if (fieldKey === "online") continue;
    const v = record[fieldKey];
    if (v === undefined || v === null || v === "") continue;
    if (field.type === "time" && typeof v === "number") parts.push(formatTime(v));
    else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") parts.push(String(v));
    if (parts.length >= 3) break;
  }
  return parts.join(" · ");
}

/** One that has entries itself gets the whole width, below its name. */
const isNested = ({ type, value }: { type: PortType; value: Json | undefined }) =>
  ["struct", "list", "map"].includes(type.type) &&
  typeof value === "object" &&
  value !== null &&
  Object.keys(value).length > 0;
</script>

<template>
  <span v-if="value === null || value === undefined" class="muted" :title="describeType(type)">not set</span>
  <span v-else-if="kind === 'boolean'" class="boolean" :class="{ yes: value }">{{ value ? "on" : "off" }}</span>
  <span v-else-if="number" class="number">
    <span v-if="number.share !== null" class="meter" aria-hidden="true">
      <span :style="{ width: `${number.share}%` }" />
    </span>
    {{ number.text }}
  </span>
  <time v-else-if="kind === 'time'" class="mono">{{ formatTime(value as number) }}</time>
  <span v-else-if="kind === 'color'" class="color mono">
    <i :style="{ background: String(value) }" /> {{ value }}
  </span>
  <a v-else-if="kind === 'ref'" :href="urlOf?.(String(value))">
    {{ objects.get(String(value))?.descriptor.name ?? value }}
  </a>
  <template v-else-if="isStructCollection">
    <span v-if="entries.length === 0" class="muted">empty (0 entries)</span>
    <div v-else class="map-box">
      <button type="button" class="map-bar" :aria-expanded="boxExpanded" @click="isBoxOpen = !boxExpanded">
        <span class="map-bar-left">
          <Icon name="caret-right" filled class="caret" :class="{ open: boxExpanded }" />
          <b>{{ entries.length }}</b> {{ entries.length === 1 ? "entry" : "entries" }}
        </span>
        <span class="mono muted">{{ boxExpanded ? "click row to inspect" : "collapsed" }}</span>
      </button>
      <template v-if="boxExpanded">
        <div v-for="entry in entries" :key="entry.key" class="map-entry">
          <button type="button" class="map-row" :aria-expanded="expandedRows.has(entry.key)" @click="toggleRow(entry.key)">
            <span class="map-key">
              <span
                v-if="onlineOf(entry.value) !== null"
                class="dot"
                :style="{ color: onlineOf(entry.value) ? 'var(--good)' : 'var(--warn)' }"
              />
              <a
                v-if="kind === 'map' && objects.has(entry.key)"
                :href="urlOf?.(entry.key)"
                @click.stop
              >{{ entry.key }}</a>
              <span v-else>{{ entry.key }}</span>
            </span>
            <span class="map-summary">{{ summaryOf(entry.type, entry.value) }}</span>
            <Icon name="caret-right" filled class="caret" :class="{ open: expandedRows.has(entry.key) }" />
          </button>
          <div v-if="expandedRows.has(entry.key)" class="map-detail">
            <ValueView :type="entry.type" :value="entry.value" />
          </div>
        </div>
      </template>
    </div>
  </template>
  <template v-else-if="kind === 'struct' || kind === 'list' || kind === 'map'">
    <span v-if="entries.length === 0" class="muted">empty</span>
    <details v-else :class="{ plain: kind === 'struct' }" :open="kind === 'struct' || entries.length <= MANY">
      <summary>{{ entries.length === 1 ? "1 entry" : `${entries.length} entries` }}</summary>
      <dl>
        <template v-for="entry in entries" :key="entry.key">
          <dt :class="{ nested: isNested(entry) }">
            <a v-if="kind === 'map' && objects.has(entry.key)" :href="urlOf?.(entry.key)">{{ entry.key }}</a>
            <template v-else>{{ entry.key }}</template>
          </dt>
          <dd :class="{ nested: isNested(entry) }"><ValueView :type="entry.type" :value="entry.value" /></dd>
        </template>
      </dl>
    </details>
  </template>
  <span v-else-if="typeof value === 'string'" class="text">{{ value || "(empty)" }}</span>
  <pre v-else class="mono">{{ JSON.stringify(value, null, 2) }}</pre>
</template>

<style scoped>
.boolean {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  font-family: "JetBrains Mono", "Cascadia Code", ui-monospace, monospace;
}
.boolean::before {
  content: "";
  display: inline-block;
  width: 0.45rem;
  height: 0.45rem;
  border-radius: 50%;
  border: 1.5px solid var(--text-muted);
}
.boolean.yes::before {
  background: var(--good);
  border-color: var(--good);
}
.number {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  font-family: "JetBrains Mono", "Cascadia Code", ui-monospace, monospace;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.meter {
  display: inline-block;
  width: 4.5rem;
  height: 0.25rem;
  border-radius: 99px;
  background: var(--bg-active);
  overflow: hidden;
}
.meter span {
  display: block;
  height: 100%;
  background: var(--accent);
}
.color i {
  display: inline-block;
  width: 0.9em;
  height: 0.9em;
  vertical-align: -0.15em;
  border-radius: 3px;
  border: 1px solid var(--border-default);
}
.text {
  overflow-wrap: anywhere;
}
.map-box {
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-canvas);
  overflow: hidden;
  min-width: 0;
}
.map-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  width: 100%;
  min-height: 0;
  padding: 0.28rem 0.55rem;
  border: 0;
  border-radius: 0;
  background: var(--bg-elevated);
  color: var(--text-secondary);
  font-size: 0.72rem;
  font-weight: 400;
  text-align: left;
}
.map-bar:hover {
  background: var(--bg-active);
  color: var(--text-primary);
}
.map-bar-left {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
}
.map-entry {
  border-top: 1px solid var(--border-subtle);
}
.map-row {
  display: grid;
  grid-template-columns: minmax(7rem, 11rem) minmax(0, 1fr) auto;
  gap: 0.5rem;
  align-items: center;
  width: 100%;
  min-height: 0;
  padding: 0.3rem 0.55rem;
  border: 0;
  border-radius: 0;
  background: transparent;
  font-size: 0.76rem;
  font-weight: 400;
  text-align: left;
}
.map-row:hover {
  background: var(--bg-elevated);
}
.map-key {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
  font-family: "JetBrains Mono", "Cascadia Code", ui-monospace, monospace;
  font-size: 0.73rem;
}
.map-key > :last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.map-summary {
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.73rem;
}
.map-detail {
  padding: 0.4rem 0.65rem 0.55rem 1.25rem;
  border-top: 1px dashed var(--border-subtle);
  background: var(--bg-surface);
}
.caret {
  --icon: 0.65rem;
  color: var(--text-muted);
  transition: transform 0.1s;
}
.caret.open {
  transform: rotate(90deg);
}
.plain > summary {
  display: none;
}
summary {
  cursor: pointer;
  color: var(--text-secondary);
  font-size: 0.76rem;
}
dl {
  display: grid;
  /* Long names are divided, so that there is room for the values. */
  grid-template-columns: fit-content(min(13rem, 38vw)) minmax(0, 1fr);
  gap: 0.2rem 0.85rem;
  margin: 0.2rem 0 0;
}
dt {
  color: var(--text-muted);
  overflow-wrap: anywhere;
}
dd {
  margin: 0;
  min-width: 0;
}
.nested {
  grid-column: 1 / -1;
}
dd.nested {
  margin-bottom: 0.35rem;
  padding-left: 0.75rem;
  border-left: 2px solid var(--border-default);
}
pre {
  margin: 0;
  white-space: pre-wrap;
}
</style>
