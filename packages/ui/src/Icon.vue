<script setup lang="ts">
// An icon by its name in Phosphor, such as "timer". Filled is for what is on. It has the colour of the
// text around it. One from a plugin is a picture, given by its address.
import { computed } from "vue";

const { name, filled = false } = defineProps<{ name: string; filled?: boolean }>();
const isPicture = computed(() => name.startsWith("/") && !name.startsWith("/icons/"));
/** "/icons/timer.svg" is how the Host writes the name. */
const address = computed(() => {
  const plain = name.replace(/^\/icons\//, "").replace(/\.svg$/, "");
  return `url("/icons/${plain.replace(/[^a-z0-9-]/g, "")}${filled ? "-fill" : ""}.svg")`;
});
</script>

<template>
  <img v-if="isPicture" :src="name" alt="" class="icon" />
  <span v-else class="icon drawn" :style="{ maskImage: address }" aria-hidden="true" />
</template>

<style scoped>
.icon {
  flex: none;
  width: var(--icon, 1.2em);
  height: var(--icon, 1.2em);
}
img {
  border-radius: 0.25rem;
}
.drawn {
  display: inline-block;
  background: currentColor;
  mask: center / contain no-repeat;
}
@media (forced-colors: active) {
  .drawn {
    background: CanvasText;
  }
}
</style>
