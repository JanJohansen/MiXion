<script setup lang="ts">
// The name of something that is on or off, which turns it, and how it is now.
import Icon from "@mixion/ui/Icon.vue";

defineProps<{ icon: string; name: string; isOn: boolean; state: string; disabled?: boolean }>();
const emit = defineEmits<{ turn: [] }>();
</script>

<template>
  <button type="button" role="switch" class="turn plain" :aria-checked="isOn" :aria-label="name" :disabled @click="emit('turn')">
    <span class="badge"><Icon :name="icon" :filled="isOn" /></span>
    <span class="what">
      <strong :title="name">{{ name }}</strong>
      <small>{{ state }}</small>
    </span>
  </button>
</template>

<style scoped>
.turn {
  display: flex;
  flex: 1;
  gap: 0.75rem;
  align-items: center;
  min-width: 0;
  height: var(--high, 3rem);
  padding: 0;
  border-radius: 1.5rem 0.95rem 0.95rem 1.5rem;
  text-align: left;
}
[aria-checked="true"] > .badge {
  background: var(--fill);
  color: var(--on-fill);
}
.what {
  display: grid;
  flex: 1;
  min-width: 0;
}
strong {
  overflow: hidden;
  font-weight: 550;
  text-overflow: ellipsis;
  white-space: nowrap;
}
small {
  color: var(--dim);
  font-size: 0.9rem;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}
.turn:active:enabled > .badge {
  transform: scale(0.92);
}
@media (prefers-reduced-motion: no-preference) {
  .badge {
    transition: background 0.15s, transform 0.1s;
  }
}
/* Two lines for the name, since the bar also tells how it is. */
@container tile (width < 190px) {
  .turn {
    gap: 0.6rem;
  }
  .badge {
    width: 2.6rem;
    height: 2.6rem;
  }
  strong {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    font-size: 0.94rem;
    line-height: 1.2;
    white-space: normal;
  }
  small {
    display: none;
  }
}
</style>
