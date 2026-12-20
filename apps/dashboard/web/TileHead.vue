<script setup lang="ts">
// The name of a tile, and what is beside it.
import Icon from "@mixion/ui/Icon.vue";

defineProps<{ icon: string; name: string }>();
</script>

<template>
  <header>
    <Icon :name="icon" />
    <strong :title="name">{{ name }}</strong>
    <slot />
  </header>
</template>

<style scoped>
header {
  --icon: 1.4rem;
  display: flex;
  flex: none;
  gap: 0.6rem;
  align-items: center;
  min-width: 0;
  height: 1.75rem;
  padding: 0 0.25rem;
  color: var(--dim);
}
strong {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--text);
  font-weight: 550;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@container tile (width < 190px) {
  header {
    gap: 0.45rem;
    --icon: 1.2rem;
  }
}
</style>
