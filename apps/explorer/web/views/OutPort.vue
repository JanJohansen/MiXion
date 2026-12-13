<script setup lang="ts">
import type { Json, Port } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import ValueView from "@mixion/ui/ValueView.vue";

const props = defineProps<{ object: RemoteObject; name: string; type: Port }>();
const { value, stale } = useValue<Json>(() => props.object.port(`outs.${props.name}`), { maxHz: 20 });
</script>

<template>
  <div class="out" :class="{ stale }">
    <ValueView :type :value />
    <small v-if="stale" class="chip warn">stale</small>
  </div>
</template>

<style scoped>
.out {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  align-items: center;
}
.stale > :first-child {
  opacity: 0.6;
}
</style>
