<script setup lang="ts">
// How all our apps are laid out: a side bar with what can be chosen, and the chosen thing beside it.
// The side bar can be made wider, and hidden. On a narrow page it slides in over the rest (DESIGN 14.2, 14.18).
import { onScopeDispose, ref, useId } from "vue";
import { fitWidth, isPaletteKey, isSideHidden, isSideKey, openPaletteIn, SIDE_EVENT, sideWidth } from "./frame";
import Icon from "./Icon.vue";

const {
  title,
  label,
  inFrame = window.parent !== window,
  hasSide = true,
} = defineProps<{
  title: string;
  /** What is in the side bar, for those who cannot see it. */
  label: string;
  /** The page around it has a button for the side bar. */
  inFrame?: boolean;
  /** The content is something to read, with space around it. */
  isPage?: boolean;
  /** Single-pane pages such as Settings can omit the side bar. */
  hasSide?: boolean;
}>();

const id = useId();
const narrow = window.matchMedia("(max-width: 50rem)");
const isNarrow = ref(narrow.matches);
/** Only on a narrow page. */
const isOpen = ref(false);
function toggle(): void {
  if (!hasSide) return;
  if (isNarrow.value) isOpen.value = !isOpen.value;
  else isSideHidden.value = !isSideHidden.value;
}

const listen = (target: EventTarget, name: string, listener: (event: any) => void) => {
  target.addEventListener(name, listener);
  onScopeDispose(() => target.removeEventListener(name, listener));
};
listen(narrow, "change", () => (isNarrow.value = narrow.matches));
listen(window, SIDE_EVENT, toggle);
// Something has been chosen.
listen(window, "hashchange", () => (isOpen.value = false));
listen(window, "keydown", (event: KeyboardEvent) => {
  if (event.key === "Escape") isOpen.value = false;
  if (isPaletteKey(event) && window.parent !== window) {
    event.preventDefault();
    openPaletteIn(window.parent);
    return;
  }
  if (!isSideKey(event)) return;
  event.preventDefault();
  toggle();
});

const STEP = 20;
const isDragging = ref(false);
/** The normal action of the mouse is prevented too, or the browser begins to drag what is now below the pointer. */
function resize(event: PointerEvent): void {
  const grip = event.currentTarget as HTMLElement;
  const from = event.clientX - sideWidth.value;
  isDragging.value = true;
  grip.setPointerCapture(event.pointerId);
  const move = ({ clientX }: PointerEvent) => (sideWidth.value = fitWidth(clientX - from));
  grip.addEventListener("pointermove", move);
  grip.addEventListener(
    "lostpointercapture",
    () => {
      isDragging.value = false;
      grip.removeEventListener("pointermove", move);
    },
    { once: true },
  );
}
const resizeBy = (change: number) => (sideWidth.value = fitWidth(sideWidth.value + change));
</script>

<template>
  <div class="workbench" :class="{ narrow: isNarrow }" :style="{ '--side': `${sideWidth}px` }">
    <header v-if="hasSide && isNarrow" class="top">
      <button type="button" class="bare" :aria-expanded="isOpen" :aria-controls="id" @click="toggle">
        <Icon name="list" />
        <span>{{ title }}</span>
      </button>
    </header>
    <button
      v-else-if="hasSide && isSideHidden && !inFrame"
      type="button"
      class="strip"
      title="Show the side bar (Ctrl+B)"
      aria-label="Show the side bar"
      @click="toggle"
    >
      <Icon name="sidebar-simple" />
    </button>
    <div v-if="hasSide && isNarrow && isOpen" class="shade" @click="isOpen = false" />
    <nav v-if="hasSide" v-show="isNarrow ? isOpen : !isSideHidden" :id class="side" :aria-label="label">
      <header>
        <h1>{{ title }}</h1>
        <slot name="status" />
        <button type="button" class="bare hide" title="Hide the side bar (Ctrl+B)" aria-label="Hide the side bar" @click="toggle">
          <Icon name="sidebar-simple" />
        </button>
      </header>
      <slot name="side" />
    </nav>
    <div
      v-if="hasSide && !isNarrow && !isSideHidden"
      class="grip"
      :class="{ dragging: isDragging }"
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the side bar"
      :aria-valuenow="sideWidth"
      tabindex="0"
      @mousedown.prevent
      @pointerdown="resize"
      @keydown.left.prevent="resizeBy(-STEP)"
      @keydown.right.prevent="resizeBy(STEP)"
    />
    <main :class="{ page: isPage }">
      <slot />
    </main>
  </div>
</template>

<style scoped>
.workbench {
  position: relative;
  display: flex;
  height: var(--workbench, 100dvh);
  overflow: hidden;
}
.side {
  display: flex;
  flex-direction: column;
  flex: none;
  gap: 0.45rem;
  width: var(--side);
  min-height: 0;
  padding: 0 0.45rem 0.55rem;
  overflow: hidden;
  background: var(--bg-sidebar);
}
.side > header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  height: 2.25rem;
  flex: none;
  margin: 0 -0.45rem;
  padding: 0 0.45rem 0 0.75rem;
  border-bottom: 1px solid var(--border-subtle);
}
h1 {
  flex: 1;
  min-width: 0;
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-secondary);
}
.bare {
  min-height: 0;
  padding: 0.22rem;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--text-muted);
  --icon: 1rem;
}
.bare:hover {
  background: var(--bg-elevated);
  color: var(--text-primary);
}
.grip {
  position: relative;
  flex: none;
  width: 5px;
  margin-right: -4px;
  background: linear-gradient(to right, var(--border-subtle) 0 1px, transparent 1px);
  cursor: col-resize;
  touch-action: none;
  z-index: 4;
}
.grip:hover,
.grip.dragging,
.grip:focus-visible {
  background: linear-gradient(to right, var(--accent) 0 2px, transparent 2px);
  outline: 0;
}
main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  background: var(--bg-canvas);
}
.page {
  padding: 1.15rem 1.4rem 3rem;
}
.page > :slotted(*) {
  max-width: 62rem;
}
.narrow .page {
  padding: 0.85rem;
}
.strip {
  flex: none;
  align-self: stretch;
  display: flex;
  padding: 0.6rem 0.25rem;
  border: 0;
  border-right: 1px solid var(--border-subtle);
  border-radius: 0;
  background: var(--bg-sidebar);
  color: var(--text-muted);
}
.narrow {
  flex-direction: column;
}
.top {
  flex: none;
  padding: 0.25rem 0.55rem;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-sidebar);
}
.top .bare {
  color: var(--text-primary);
  font-weight: 600;
}
.narrow .side {
  position: absolute;
  z-index: 20;
  inset: 0 auto 0 0;
  width: min(85%, 20rem);
  box-shadow: var(--shadow-pop);
}
.shade {
  position: absolute;
  z-index: 19;
  inset: 0;
  background: rgb(0 0 0 / 0.45);
}
</style>
