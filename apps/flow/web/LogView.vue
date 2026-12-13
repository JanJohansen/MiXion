<script setup lang="ts">
// Earlier values of a port, and then new ones as they come.
import type { Entry, Gap, Json, PortType } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { formatTime } from "@mixion/ui/text";
import ValueView from "@mixion/ui/ValueView.vue";
import { onScopeDispose, shallowRef } from "vue";

const props = defineProps<{ object: RemoteObject; port: `ins.${string}` }>();

const SHOWN = 200;
const entries = shallowRef<(Entry | Gap)[]>([]);
const following = props.object.port(props.port).follow({ last: SHOWN });
onScopeDispose(() => void following.return());
void (async () => {
  for await (const entry of following) entries.value = [entry, ...entries.value].slice(0, SHOWN);
})();

const typeOf = (value: Json): PortType => {
  const isSimple = ["boolean", "number", "string"].includes(typeof value);
  return { type: isSimple ? typeof value : "any" } as PortType;
};
</script>

<template>
  <p v-if="entries.length === 0" class="dim">Nothing has arrived yet.</p>
  <ol v-else aria-label="Log">
    <li v-for="entry in entries" :key="'gap' in entry ? `gap ${entry.from}` : `${entry.run} ${entry.seq}`">
      <span v-if="'gap' in entry" class="dim">Something may be missing here</span>
      <template v-else>
        <time class="dim">{{ formatTime(entry.time) }}</time>
        <ValueView :type="typeOf(entry.value)" :value="entry.value" />
      </template>
    </li>
  </ol>
</template>

<style scoped>
ol {
  max-height: 22rem;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}
li {
  display: flex;
  gap: 0.8rem;
}
time {
  flex: none;
  font-variant-numeric: tabular-nums;
}
</style>
