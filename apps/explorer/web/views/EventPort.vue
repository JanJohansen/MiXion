<script setup lang="ts">
import type { Entry, EventPort, Gap, Json } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { onScopeDispose, shallowRef } from "vue";
import { formatTime } from "../logic";
import ValueView from "../values/ValueView.vue";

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
  <p v-if="entries.length === 0" class="dim">Nothing has happened yet.</p>
  <ol v-else>
    <li v-for="entry in entries" :key="'gap' in entry ? `gap ${entry.from}` : `${entry.run} ${entry.seq}`">
      <span v-if="'gap' in entry" class="dim">Events may be missing here</span>
      <template v-else>
        <time class="dim">{{ formatTime(entry.time) }}</time>
        <span v-for="(field, key) in type.data" :key="key" class="field">
          <span class="dim">{{ field.label ?? key }}</span>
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
}
li {
  display: flex;
  flex-wrap: wrap;
  gap: 0 1rem;
}
.field {
  display: flex;
  gap: 0.4rem;
}
time {
  font-variant-numeric: tabular-nums;
}
</style>
