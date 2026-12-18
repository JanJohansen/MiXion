<script setup lang="ts">
// How all our apps are laid out: a side bar with what can be chosen, and the chosen thing beside it.
// The side bar can be made wider, and hidden. On a narrow page it slides in over the rest.
import { onScopeDispose, ref, useId } from "vue";
import { fitWidth, isSideHidden, isSideKey, SIDE_EVENT, sideWidth } from "./frame";
import Icon from "./Icon.vue";

const { title, label, inFrame = window.parent !== window } = defineProps<{
  title: string;
  /** What is in the side bar, for those who cannot see it. */
  label: string;
  /** The page around it has a button for the side bar. */
  inFrame?: boolean;
  /** The content is something to read, with space around it. */
  isPage?: boolean;
}>();

const id = useId();
const narrow = window.matchMedia("(max-width: 50rem)");
const isNarrow = ref(narrow.matches);
/** Only on a narrow page. */
const isOpen = ref(false);
function toggle(): void {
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
  if (!isSideKey(event)) return;
  event.preventDefault();
  toggle();
});

const STEP = 20;
/** The normal action of the mouse is prevented too, or the browser begins to drag what is now below the pointer. */
function resize(event: PointerEvent): void {
  const grip = event.currentTarget as HTMLElement;
  const from = event.clientX - sideWidth.value;
  grip.setPointerCapture(event.pointerId);
  const move = ({ clientX }: PointerEvent) => (sideWidth.value = fitWidth(clientX - from));
  grip.addEventListener("pointermove", move);
  grip.addEventListener("lostpointercapture", () => grip.removeEventListener("pointermove", move), { once: true });
}
const resizeBy = (change: number) => (sideWidth.value = fitWidth(sideWidth.value + change));
</script>

<template>
  <div class="workbench" :class="{ narrow: isNarrow }" :style="{ '--side': `${sideWidth}px` }">
    <header v-if="isNarrow" class="top">
      <button type="button" class="bare" :aria-expanded="isOpen" :aria-controls="id" @click="toggle">
        <Icon name="list" />
        <span>{{ title }}</span>
      </button>
    </header>
    <button v-else-if="isSideHidden && !inFrame" type="button" class="strip" title="Show the side bar (Ctrl+B)" aria-label="Show the side bar" @click="toggle">
      <Icon name="sidebar-simple" />
    </button>
    <div v-if="isNarrow && isOpen" class="shade" @click="isOpen = false" />
    <nav v-show="isNarrow ? isOpen : !isSideHidden" :id class="side" :aria-label="label">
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
      v-if="!isNarrow && !isSideHidden"
      class="grip"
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
  gap: 0.6rem;
  width: var(--side);
  min-height: 0;
  padding: 0.65rem 0.5rem 0.65rem 0.85rem;
  overflow: hidden;
  background: var(--panel);
}
.side > header {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-height: 1.9rem;
}
h1 {
  flex: 1;
  min-width: 0;
  font-size: 1.05rem;
}
.bare {
  min-height: 0;
  padding: 0.25rem;
  border: 0;
  background: none;
  color: var(--dim);
  --icon: 1.25rem;
}
.bare:hover {
  color: var(--text);
}
.grip {
  flex: none;
  width: 5px;
  border-right: 1px solid var(--line);
  background: var(--panel);
  cursor: col-resize;
  touch-action: none;
}
.grip:hover,
.grip:active,
.grip:focus-visible {
  background: var(--accent);
  outline: 0;
}
main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
}
.page {
  padding: 1.5rem 2rem 4rem;
}
.page > :slotted(*) {
  max-width: 62rem;
}
.narrow .page {
  padding: 1rem;
}
.strip {
  flex: none;
  align-self: stretch;
  display: flex;
  padding: 0.75rem 0.3rem;
  border: 0;
  border-right: 1px solid var(--line);
  border-radius: 0;
  background: var(--panel);
  color: var(--dim);
}
.narrow {
  flex-direction: column;
}
.top {
  flex: none;
  padding: 0.25rem 0.6rem;
  border-bottom: 1px solid var(--line);
  background: var(--panel);
}
.top .bare {
  color: var(--text);
  font-weight: 600;
}
.narrow .side {
  position: absolute;
  z-index: 20;
  inset: 0 auto 0 0;
  width: min(85%, 22rem);
  box-shadow: 4px 0 18px rgb(0 0 0 / 0.3);
}
.shade {
  position: absolute;
  z-index: 19;
  inset: 0;
  background: rgb(0 0 0 / 0.35);
}
</style>
