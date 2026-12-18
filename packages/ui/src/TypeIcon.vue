<script setup lang="ts">
// The icon of a type in the colour of its kind. Filled is for what is on.
import type { ResolvedType } from "@mixion/core";
import { computed } from "vue";
import Icon from "./Icon.vue";
import { iconOf, kindOf } from "./kinds";

const { type, category = "", filled = false } = defineProps<{
  type: ResolvedType | undefined;
  /** Of the offer to make one, if there is one. */
  category?: string | undefined;
  filled?: boolean;
}>();
const kind = computed(() => kindOf(type, category));
</script>

<template>
  <span class="type-icon" :class="[`kind-${kind}`, { filled }]"><Icon :name="iconOf(type, kind)" :filled /></span>
</template>

<style scoped>
.type-icon {
  --icon: 66%;
  display: inline-grid;
  flex: none;
  place-items: center;
  width: var(--type-icon, 1.6rem);
  height: var(--type-icon, 1.6rem);
  border-radius: 28%;
  vertical-align: middle;
  color: var(--kind);
  background: color-mix(in srgb, var(--kind) 14%, transparent);
}
.filled {
  background: color-mix(in srgb, var(--kind) 26%, transparent);
}
</style>
