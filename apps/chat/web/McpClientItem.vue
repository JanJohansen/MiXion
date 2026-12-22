<script setup lang="ts">
// An MCP client in the list, which says when it waits for a person.
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";

const { client } = defineProps<{ name: string; client: RemoteObject<DefinitionOf<"McpClient@1">> }>();
const { value: requests } = useValue(() => client.outs.requests);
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
