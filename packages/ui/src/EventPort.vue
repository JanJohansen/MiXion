<script setup lang="ts">
import type { Entry, EventPort, Gap, Json } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { onScopeDispose, shallowRef } from "vue";
import { formatTime } from "./text";
import ValueView from "./ValueView.vue";

const props = defineProps<{ object: RemoteObject; name: string; type: EventPort }>();

const SHOWN = 10;
const entries = shallowRef<(Entry | Gap)[]>([]);
const following = props.object.port(`events.${props.name}`).follow({ last: SHOWN });
onScopeDispose(() => void following.return());
void (async () => {
  for await (const entry of following) entries.value = [entry, ...entries.value].slice(0, SHOWN);
})();

const fieldOf = (entry: Entry, name: string) => (entry.value as Record<string, Json>)[name];
</script>

<template>
  <p v-if="entries.length === 0" class="muted">Nothing has happened yet.</p>
  <ol v-else>
    <li v-for="entry in entries" :key="'gap' in entry ? `gap ${entry.from}` : `${entry.run} ${entry.seq}`">
      <span v-if="'gap' in entry" class="muted">Events may be missing here</span>
      <template v-else>
        <time class="muted mono">{{ formatTime(entry.time) }}</time>
        <span v-for="(field, key) in type.data" :key="key" class="field">
          <span class="muted">{{ field.label ?? key }}</span>
          <ValueView :type="field" :value="fieldOf(entry, String(key))" />
        </span>
      </template>
    </li>
  </ol>
</template>

<style scoped>
ol {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
}
li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.15rem 0.9rem;
  padding: 0.22rem 0;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 0.76rem;
}
li:last-child {
  border-bottom: 0;
}
.field {
  display: inline-flex;
  align-items: baseline;
  gap: 0.35rem;
}
time {
  font-variant-numeric: tabular-nums;
}
</style>
