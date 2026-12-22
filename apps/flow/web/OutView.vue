<script setup lang="ts">
// The value of an output, on a node: large if it can be long, and a countdown for a time to come.
import type { PortType } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { useHub } from "@mixion/sdk/vue";
import ValueView from "@mixion/ui/ValueView.vue";
import { computed, onScopeDispose, ref, watch } from "vue";
import { type ControlPlace, formatRemaining, typeOfValue } from "./logic";
import { useShownValue, useStore, valuePort } from "./store";

const props = defineProps<{ object: RemoteObject; place: ControlPlace; isSeen: boolean }>();
const store = useStore();
const hub = useHub();
const isNear = ref(false);
const { value, stale } = useShownValue(() => (props.isSeen ? valuePort(store, props.object, props.place.port) : undefined), () => isNear.value);
const type = computed(() => typeOfValue(props.place.type as PortType, value.value));

const now = ref(hub.now());
let timer: ReturnType<typeof setInterval> | undefined;
const remaining = computed(() => (type.value.type === "time" ? Number(value.value ?? 0) - now.value : 0));
watch(
  value,
  () => {
    clearInterval(timer);
    now.value = hub.now();
    if (remaining.value <= 0) return;
    timer = setInterval(() => {
      now.value = hub.now();
      if (remaining.value <= 0) clearInterval(timer);
    }, 200);
  },
  { immediate: true },
);
onScopeDispose(() => clearInterval(timer));
</script>

<template>
  <div v-if="place.isLarge" class="large" :class="{ stale }" @pointerdown.stop @wheel.stop @mouseenter="isNear = true" @mouseleave="isNear = false">
    <ValueView :type :value />
  </div>
  <div v-else class="small" :class="{ stale }" @mouseenter="isNear = true" @mouseleave="isNear = false">
    <span class="dim">{{ place.type.label ?? place.name }}</span>
    <strong v-if="remaining > 0" role="timer">{{ formatRemaining(remaining) }}</strong>
    <ValueView v-else :type :value />
  </div>
</template>

<style scoped>
.large {
  height: 100%;
  padding: 4px 8px;
  border-radius: 0.4rem;
  background: var(--back);
  overflow: auto;
  overscroll-behavior: contain;
  user-select: text;
  cursor: auto;
  touch-action: pan-y;
  white-space: pre-wrap;
}
.small {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: 100%;
}
strong {
  font-variant-numeric: tabular-nums;
}
.stale {
  opacity: 0.6;
}
</style>
