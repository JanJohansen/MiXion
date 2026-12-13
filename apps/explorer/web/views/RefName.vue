<script setup lang="ts">
// "Ceiling light on" with a link to the object, for "esp32-a1b2c3/ceiling#outs.on"
import { computed } from "vue";
import { routeTo } from "../route";
import { useStore } from "../store";

const props = defineProps<{ portRef: string }>();
const { objects } = useStore();
const target = computed(() => {
  const [object = "", port = ""] = props.portRef.split("#");
  return { object, port, descriptor: objects.value.get(object)?.descriptor };
});
</script>

<template>
  <span class="ref" :title="portRef">
    <a :href="routeTo('object', target.object)">{{ target.descriptor?.name ?? target.object }}</a>
    <code class="dim">{{ target.port }}</code>
    <small v-if="!target.descriptor?.online" class="dim">(offline)</small>
  </span>
</template>

<style scoped>
.ref {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 0.4rem;
}
</style>
