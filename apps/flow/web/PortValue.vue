<script setup lang="ts">
// The value that a port has now.
import type { Json } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import { shortText } from "@mixion/ui/text";
import type { PortPlace } from "./logic";
import { useStore, valuePort } from "./store";

const props = defineProps<{
  object: RemoteObject;
  port: PortPlace;
  /** Shown while there is no value, or instead of it with `onlyType`. */
  typeName?: string;
  onlyType?: boolean;
}>();
const store = useStore();
/** More is only noise to the eye. */
const { value, stale } = useValue<Json>(() => valuePort(store, props.object, props.port.port), { maxHz: 10 });
</script>

<template>
  <span v-if="typeName && (onlyType || value === null || value === undefined)" class="type-name">{{ typeName }}</span>
  <span
    v-else
    class="value"
    :class="{ on: value === true, stale }"
    :title="`${JSON.stringify(value)}${stale ? ' (stale)' : ''}`"
  >
    {{ shortText(port.type, value) }}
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
