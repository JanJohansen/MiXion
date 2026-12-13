<script setup lang="ts">
// The value that a port has now.
import type { Json } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import { shortText } from "@mixion/ui/text";
import type { PortPlace } from "./logic";

const props = defineProps<{ object: RemoteObject; port: PortPlace }>();
/** More is only noise to the eye. */
const { value, stale } = useValue<Json>(() => props.object.port(props.port.port as `outs.${string}`), { maxHz: 10 });
</script>

<template>
  <span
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
