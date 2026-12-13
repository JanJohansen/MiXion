<script setup lang="ts">
import type { Descriptor, RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";

const props = defineProps<{ object: RemoteObject; descriptor: Descriptor }>();
const { value: count, stale } = useValue(() => props.object.port("outs.count"));
</script>

<template>
  <section :class="{ stale }">
    <h2>{{ descriptor.name }}</h2>
    <output>{{ count ?? "–" }}</output>
    <button :disabled="!descriptor.online" @click="object.port('calls.add')()">Add</button>
    <button :disabled="!descriptor.online" @click="object.port('calls.reset')()">Reset</button>
  </section>
</template>

<style scoped>
output {
  display: block;
  font-size: 3rem;
}
button {
  font: inherit;
  padding: 0.4rem 1rem;
  margin-right: 0.5rem;
}
.stale {
  opacity: 0.5;
}
</style>
