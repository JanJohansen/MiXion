<script setup lang="ts">
// The tiles of one dashboard, and what moves them. While one is held, the page shows where it will
// land, and it is saved when it is put down.
import type { Json } from "@mixion/core";
import Icon from "@mixion/ui/Icon.vue";
import type { ObjectItem } from "@mixion/ui/lists";
import { computed, nextTick, onMounted, onScopeDispose, ref, shallowRef, watch } from "vue";
import { COLUMNS } from "../shared/grid";
import { begunFree, changesTo, movedTo, PAGE, panelOf, placesIn, removed } from "../shared/layout";
import { type Box, COLUMN, type Content, GAP, ROW } from "../shared/tiles";
import { useOpenPanels } from "./open-panels";
import PanelTile from "./PanelTile.vue";
import Tile from "./Tile.vue";

const props = defineProps<{ content: Content; isEditing: boolean; dashboard: ObjectItem }>();
const emit = defineEmits<{ change: [change: Record<string, Json>]; open: [tile: string] }>();

/** With less than this, the page has half as many columns. */
const NARROW = 820;
const board = ref<HTMLElement>();
const width = ref(NARROW);
const observer = new ResizeObserver(([entry]) => (width.value = entry!.contentRect.width));
onMounted(() => observer.observe(board.value!));
onScopeDispose(() => observer.disconnect());
const isNarrow = computed(() => width.value < NARROW);
const isFree = computed(() => props.content.look === "free" && !isNarrow.value);
const canMove = computed(() => props.isEditing && !isNarrow.value);

const panels = useOpenPanels(props.dashboard.descriptor.id);
/** While it is being changed, all of it can be seen. */
const isOpen = (id: string) => props.isEditing || panels.isOpen(id);
const isPanel = (id: string) => props.content.tiles![id]!.kind === "panel";
const isEmpty = (id: string) => !Object.keys(props.content.tiles!).some((other) => panelOf(props.content, other) === id);
const view = computed(() => ({ width: width.value, isNarrow: isNarrow.value, isOpen }));

/** How it would be if what is held were put down now. */
const held = shallowRef<{ id: string; content: Content } | null>(null);
const saved = computed(() => placesIn(props.content, view.value));
const places = computed(() => (held.value ? placesIn(held.value.content, view.value) : saved.value));
/**
 * Also the order for the keyboard and for those who listen. It stays the same while a tile is held,
 * since an element that is moved in the page loses the focus.
 */
const order = computed(() => Object.keys(saved.value).filter((id) => id in places.value));
/** Gives it back when a tile got another place in the order, so that the next key reaches it too. */
watch(order, async () => {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !board.value?.contains(focused)) return;
  await nextTick();
  if (focused.isConnected && document.activeElement === document.body) focused.focus();
});

/**
 * A free layout that was made on a wider page is drawn smaller, so that all of it can be seen. It
 * does not follow what is held, which would then move away from the pointer.
 */
const widest = computed(() => Math.max(0, ...Object.values(saved.value).map(({ x, w }) => x + w)));
const scale = computed(() => (isFree.value ? Math.min(1, width.value / Math.max(1, widest.value)) : 1));
const height = computed(() => scale.value * Math.max(0, ...Object.values(places.value).map(({ y, h }) => y + h)));
const styleOf = (id: string) => {
  const { x, y, w, h } = places.value[id]!;
  const [left, top] = [x * scale.value, y * scale.value];
  return { transform: `translate(${left}px, ${top}px) scale(${scale.value})`, width: `${w}px`, height: `${h}px` };
};
/** What a plugin draws gets what is left below the name. */
const insideOf = (id: string) => Math.max(40, places.value[id]!.h - 66);

/** The content with the place or the size of a tile changed by this many pixels. */
function changed(id: string, part: "place" | "size", right: number, down: number): Content {
  const { x, y, w, h } = saved.value[id]!;
  const [across, along] = [right / scale.value, down / scale.value];
  // In a free layout it stays inside the page.
  const most = isFree.value ? Math.max(width.value, widest.value) : Number.POSITIVE_INFINITY;
  const box: Box =
    part === "place"
      ? { x: Math.min(x + across, most - w), y: y + along, w, h }
      : { x, y, w: Math.min(w + across, most - x), h: h + along };
  return movedTo(props.content, width.value, id, box, part);
}
const isSame = (content: Content) => Object.keys(changesTo(props.content, content)).length === 0;
function save(content: Content) {
  if (!isSame(content)) emit("change", changesTo(props.content, content));
}

function choose(look: string) {
  const free = look === "free" && !isNarrow.value ? begunFree(props.content, view.value) : {};
  emit("change", { look, ...(Object.keys(free).length > 0 && { free }) });
}
defineExpose({ choose });

let stop: (() => void) | undefined;
onScopeDispose(() => stop?.());
function grab(id: string, part: "place" | "size", event: PointerEvent) {
  if (!canMove.value || event.button !== 0) return;
  stop?.();
  event.preventDefault();
  (event.currentTarget as HTMLElement).closest<HTMLElement>("[data-tile]")?.focus();
  const move = ({ pointerId, clientX, clientY }: PointerEvent) => {
    if (pointerId !== event.pointerId) return;
    held.value = { id, content: changed(id, part, clientX - event.clientX, clientY - event.clientY) };
  };
  const drop = ({ pointerId }: PointerEvent) => {
    if (pointerId !== event.pointerId) return;
    const last = held.value;
    stop!();
    if (last) save(last.content);
  };
  const cancel = () => stop!();
  const onEscape = ({ key }: KeyboardEvent) => key === "Escape" && stop!();
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", drop);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", onEscape);
  stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", drop);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", onEscape);
    held.value = null;
    stop = undefined;
  };
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
function onKey(id: string, event: KeyboardEvent) {
  if (!props.isEditing || held.value) return;
  if (event.key === "Delete") return remove(id);
  if (event.key === "Enter") {
    event.preventDefault();
    return emit("open", id);
  }
  const arrow = ARROWS[event.key];
  if (!arrow || !canMove.value) return;
  event.preventDefault();
  // Inside a panel there is always a grid.
  const isInGrid = !isFree.value || panelOf(props.content, id) !== PAGE;
  const column = isFree.value ? COLUMN : (width.value + GAP) / COLUMNS;
  const [across, along] = (isInGrid ? [column, ROW + GAP] : [GAP, GAP]).map((step) => step * scale.value) as [number, number];
  const part = event.shiftKey ? "size" : "place";
  let next = changed(id, part, arrow[0] * across, arrow[1] * along);
  // One step up or down changes nothing if the tile there is higher than that, or if it is at the edge
  // of a panel, so it goes past it.
  for (let steps = 2; part === "place" && isInGrid && arrow[1] !== 0 && isSame(next) && steps <= 12; steps++) {
    next = changed(id, part, 0, arrow[1] * steps * along);
  }
  save(next);
}
const remove = (id: string) => save(removed(props.content, id));
</script>

<template>
  <div
    ref="board"
    class="board"
    :data-look="isFree ? 'free' : 'grid'"
    :class="{ editing: isEditing, movable: canMove, holding: held }"
    :style="{ height: `${height}px` }"
  >
    <div
      v-for="id in order"
      :key="id"
      class="place"
      :class="{ held: held?.id === id, around: isPanel(id) }"
      :data-tile="id"
      role="group"
      :aria-label="content.tiles![id]!.name || content.tiles![id]!.object || 'Graph'"
      :tabindex="isEditing ? 0 : undefined"
      :style="styleOf(id)"
      @pointerdown="grab(id, 'place', $event)"
      @keydown.self="onKey(id, $event)"
    >
      <PanelTile
        v-if="isPanel(id)"
        :tile="content.tiles![id]!"
        :is-open="isOpen(id)"
        :is-empty="isEmpty(id)"
        :inert="isEditing"
        @toggle="panels.toggle(id)"
      />
      <Tile v-else :tile="content.tiles![id]!" :dashboard :height="insideOf(id)" :inert="isEditing" />
      <template v-if="isEditing">
        <span class="actions" @pointerdown.stop>
          <button type="button" aria-label="Change this tile" title="Change this tile" @click="emit('open', id)">
            <Icon name="pencil-simple" />
          </button>
          <button type="button" aria-label="Remove this tile" title="Remove this tile" @click="remove(id)">
            <Icon name="x" />
          </button>
        </span>
        <span
          v-if="canMove"
          class="corner"
          title="Drag to change the size, or press Shift and an arrow"
          @pointerdown.stop="grab(id, 'size', $event)"
        />
      </template>
    </div>
  </div>
</template>

<style scoped>
.board {
  position: relative;
}
.place {
  position: absolute;
  top: 0;
  left: 0;
  border-radius: 1.25rem;
  transform-origin: 0 0;
}
.editing .place {
  outline: 1.5px dashed var(--line);
  outline-offset: 3px;
}
.editing .place:focus {
  z-index: 1;
  outline: 2px solid var(--accent);
}
.movable .place {
  cursor: grab;
  touch-action: none;
}
.place.held {
  z-index: 1;
  opacity: 0.75;
  cursor: grabbing;
}
/* It is below what is in it. */
.editing .place.around:focus,
.place.around.held {
  z-index: auto;
}
@media (prefers-reduced-motion: no-preference) {
  .holding .place {
    transition:
      transform 0.15s,
      width 0.15s,
      height 0.15s;
  }
}
.actions {
  position: absolute;
  top: -0.5rem;
  right: -0.5rem;
  display: flex;
  gap: 0.3rem;
}
.actions button,
.actions button:hover:enabled {
  width: 2.5rem;
  height: 2.5rem;
  padding: 0;
  border-color: var(--border-default);
  border-radius: 50%;
  background: var(--bg-elevated);
  --icon: 1.2rem;
}
.corner {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 2.75rem;
  height: 2.75rem;
  cursor: nwse-resize;
  touch-action: none;
}
/* Only the drawing is round, since what is outside a round corner cannot be pressed. */
.corner::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: 0 0 1.25rem 0;
  background: linear-gradient(135deg, transparent 70%, var(--accent) 70%);
}
</style>
