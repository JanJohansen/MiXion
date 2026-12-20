<script setup lang="ts">
// A panel: its name, which opens and closes it, and what is behind the tiles in it (DESIGN 14.16). The
// tiles themselves are placed by the board.
import Icon from "@mixion/ui/Icon.vue";
import type { TileContent } from "../shared/tiles";

defineProps<{ tile: TileContent; isOpen: boolean; isEmpty: boolean }>();
const emit = defineEmits<{ toggle: [] }>();
</script>

<template>
  <div class="behind" :class="{ open: isOpen }">
    <button type="button" class="plain" :aria-expanded="isOpen" @click="emit('toggle')">
      <span v-if="tile.icon" class="badge"><Icon :name="tile.icon" /></span>
      <strong>{{ tile.name || "Panel" }}</strong>
      <Icon name="caret-down" class="caret" />
    </button>
    <p v-if="isOpen && isEmpty" class="dim">There is nothing in it yet.</p>
  </div>
</template>

<style scoped>
.behind {
  height: 100%;
  border-radius: 1.25rem;
  background: var(--panel);
  box-shadow: inset 0 0 0 1px var(--line);
}
/* The tiles in it reach its sides, so it is drawn a little larger than it is. */
.open {
  height: calc(100% + 12px);
  margin: -6px;
  padding: 6px;
  border-radius: 1.6rem;
  background: color-mix(in srgb, var(--text) 6%, transparent);
}
button {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  width: 100%;
  height: 64px;
  padding: 0 1.1rem 0 1.1rem;
  border-radius: inherit;
  text-align: left;
}
button:has(> .badge) {
  padding-left: 0.5rem;
}
strong {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-weight: 550;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.caret {
  --icon: 1.25rem;
  color: var(--dim);
}
.open .caret {
  transform: rotate(180deg);
}
p {
  padding: 0.6rem 1.1rem;
}
@media (prefers-reduced-motion: no-preference) {
  .caret {
    transition: transform 0.15s;
  }
}
</style>
