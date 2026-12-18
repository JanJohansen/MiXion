<script setup lang="ts">
// Where a plugin shows one of its objects in its own way (DESIGN 11.8).
import type { RemoteObject } from "@mixion/sdk";
import type { Body } from "@mixion/sdk/controls";
import { ref, watch } from "vue";
import { showBody } from "./controls";

const { extra = 0, ...props } = defineProps<{
  body: Body;
  object: RemoteObject;
  /** Height that somebody has given it besides what the plugin asks for. */
  extra?: number;
}>();

const area = ref<HTMLElement>();
const problem = ref("");
watch(
  [area, () => props.body, () => props.object.id],
  ([element, body], _, onCleanup) => {
    problem.value = "";
    if (element) onCleanup(showBody(body, element, props.object, (text) => (problem.value = text)));
  },
  { immediate: true, flush: "post" },
);
</script>

<template>
  <div class="plugin-area" :style="{ height: `${body.height + extra}px` }">
    <div ref="area" class="area" />
    <p v-if="problem" class="problem" role="alert" :title="problem">{{ problem }}</p>
  </div>
</template>

<style scoped>
.plugin-area {
  position: relative;
  min-width: 0;
}
.area {
  position: relative;
  height: 100%;
  overflow: hidden;
}
.problem {
  position: absolute;
  inset: auto 0 0;
  padding: 0.2rem 0.5rem;
  overflow: hidden;
  font-size: 0.8rem;
  text-overflow: ellipsis;
  white-space: nowrap;
  background: var(--panel);
}
</style>
