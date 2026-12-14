<script setup lang="ts">
// The title of a group in a list, which opens and closes it.
defineProps<{ title: string; count: number; isOpen: boolean; disabled?: boolean }>();
const emit = defineEmits<{ toggle: [isOpen: boolean] }>();
</script>

<template>
  <h2>
    <button type="button" :aria-expanded="isOpen" :disabled @click="emit('toggle', !isOpen)">
      <span class="arrow" aria-hidden="true" />
      <span class="title">{{ title }}</span>
      <small>{{ count }}</small>
    </button>
  </h2>
</template>

<style scoped>
h2 {
  font-size: 0.78rem;
}
button {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  width: 100%;
  padding: 0.3rem 0.5rem;
  border: 0;
  background: none;
  color: var(--dim);
  font-weight: 600;
  text-align: left;
}
button:disabled {
  opacity: 1;
}
button:hover:enabled {
  background: var(--back);
}
.title {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
small {
  font-weight: 400;
}
.arrow {
  border: 0.28rem solid transparent;
  border-left: 0.36rem solid currentColor;
  border-right: 0;
}
[aria-expanded="true"] .arrow {
  rotate: 90deg;
}
</style>
