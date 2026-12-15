<script setup lang="ts">
// An outside agent in the list, which says when it waits for a person.
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";

const { agent } = defineProps<{ name: string; agent: RemoteObject<DefinitionOf<"OutsideAgent@1">> }>();
const { value: requests } = useValue(() => agent.outs.requests);
</script>

<template>
  <span>{{ name }}</span>
  <small v-if="Object.keys(requests ?? {}).length > 0"><b>asks you</b></small>
</template>

<style scoped>
b {
  color: var(--warn);
}
</style>
