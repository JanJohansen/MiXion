<script setup lang="ts">
import type { Json, Port } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import ValueView from "@mixion/ui/ValueView.vue";
import { onScopeDispose, ref, watch } from "vue";

const props = defineProps<{ object: RemoteObject; name: string; type: Port }>();
const { value, stale } = useValue<Json>(() => props.object.port(`outs.${props.name}`), { maxHz: 20 });

// Brief subtle highlight when a live value changes after the initial read.
const pulsing = ref(false);
let seenInitial = false;
let timer: ReturnType<typeof setTimeout> | undefined;
watch(value, () => {
  if (!seenInitial) {
    seenInitial = true;
    return;
  }
  pulsing.value = true;
  clearTimeout(timer);
  timer = setTimeout(() => (pulsing.value = false), 380);
});
onScopeDispose(() => clearTimeout(timer));
</script>

<template>
  <div class="out" :class="{ stale, pulsing }">
    <ValueView :type :value />
    <small v-if="stale" class="chip warn">stale</small>
  </div>
</template>

<style scoped>
.out {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
  border-radius: var(--radius-sm);
  transition: background 0.35s ease;
}
.out > :first-child {
  min-width: 0;
  flex: 1 1 auto;
}
.pulsing {
  background: var(--good-subtle);
  transition: background 0.05s;
}
.stale > :first-child {
  opacity: 0.55;
}
</style>
