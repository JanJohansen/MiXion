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
    <button type="button" :aria-expanded="isOpen" @click="emit('toggle')">
      <Icon name="caret-right" class="caret" />
      <Icon v-if="tile.icon" :name="tile.icon" />
      <strong>{{ tile.name || "Panel" }}</strong>
    </button>
    <p v-if="isOpen && isEmpty" class="dim">There is nothing in it yet.</p>
  </div>
</template>

<style scoped>
.behind {
  height: 100%;
  border-radius: 0.95rem;
  background: var(--panel);
  box-shadow: 0 0 0 1px var(--line);
}
/* The tiles in it reach its sides, so it is drawn a little larger than it is. */
.open {
  height: calc(100% + 12px);
  margin: -6px;
  padding: 6px;
  background: color-mix(in srgb, var(--text) 5%, transparent);
}
button {
  --icon: 1.2rem;
  display: flex;
  gap: 0.55rem;
  align-items: center;
  width: 100%;
  height: 64px;
  padding: 0 0.9rem;
  border: 0;
  border-radius: inherit;
  background: none;
  color: var(--dim);
  text-align: left;
}
strong {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--text);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.open .caret {
  transform: rotate(90deg);
}
p {
  padding: 0.6rem 0.9rem;
}
@media (prefers-reduced-motion: no-preference) {
  .caret {
    transition: transform 0.15s;
  }
}
</style>
