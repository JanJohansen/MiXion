<script setup lang="ts">
// The value that a port has now. A large one is only received while somebody points at it.
import type { RemoteObject } from "@mixion/sdk";
import { shortText } from "@mixion/ui/text";
import { computed, ref, watch } from "vue";
import { isLargeType, isLargeValue, type PortPlace } from "./logic";
import { useShownValue, useStore, valuePort } from "./store";

const { isShown = true, isNear = true, hint = "", ...props } = defineProps<{
  object: RemoteObject;
  port: PortPlace;
  /** What the port is for, which is told together with the whole value. */
  hint?: string;
  /** It can be seen and read. */
  isShown?: boolean;
  /** Somebody points at it, or it is one of few. */
  isNear?: boolean;
}>();
const store = useStore();

const isLarge = ref(isLargeType(props.port.type));
const isReceived = computed(() => isShown && (isNear || !isLarge.value));
const { value, stale } = useShownValue(
  () => (isReceived.value ? valuePort(store, props.object, props.port.port) : undefined),
  () => isNear,
);
watch(value, (value) => (isLarge.value ||= isLargeValue(value)));

const LONGEST = 500;
const title = computed(() => {
  const now = JSON.stringify(value.value) ?? "null";
  const text = `${now.length > LONGEST ? `${now.slice(0, LONGEST)}…` : now}${stale.value ? " (stale)" : ""}`;
  return [hint, isReceived.value && (hint ? `Now: ${text}` : text)].filter(Boolean).join("\n");
});
</script>

<template>
  <!-- One that is not received could be another by now, so it is not shown either. -->
  <span class="value" :class="{ on: isReceived && value === true, stale }" :title>
    {{ isReceived ? shortText(port.type, value) : isShown ? "…" : "" }}
  </span>
</template>

<style scoped>
.value.on {
  color: var(--good);
  font-weight: 600;
}
.value.stale {
  color: var(--warn);
  font-style: italic;
}
</style>
