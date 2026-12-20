<script setup lang="ts">
// The title of a group in a list, which opens and closes it.
import Icon from "./Icon.vue";

defineProps<{ title: string; count: number; isOpen: boolean; disabled?: boolean }>();
const emit = defineEmits<{ toggle: [isOpen: boolean] }>();
</script>

<template>
  <h2>
    <button type="button" :aria-expanded="isOpen" :disabled @click="emit('toggle', !isOpen)">
      <Icon name="caret-right" filled class="caret" />
      <span class="title">{{ title }}</span>
      <small>{{ count }}</small>
    </button>
  </h2>
</template>

<style scoped>
h2 {
  font-size: 0.69rem;
  margin-top: 0.25rem;
}
button {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  width: 100%;
  min-height: 0;
  height: 1.5rem;
  padding: 0 0.4rem;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--text-muted);
  font-weight: 600;
  letter-spacing: 0.02em;
  text-align: left;
}
button:disabled {
  opacity: 1;
}
button:hover:enabled {
  background: var(--bg-elevated);
  color: var(--text-secondary);
}
.title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
small {
  font-family: "JetBrains Mono", "Cascadia Code", ui-monospace, monospace;
  font-size: 0.66rem;
  font-weight: 400;
}
.caret {
  --icon: 0.68rem;
  transition: transform 0.1s;
}
[aria-expanded="true"] .caret {
  transform: rotate(90deg);
}
</style>
