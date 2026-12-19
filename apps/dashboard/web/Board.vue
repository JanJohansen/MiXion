<script setup lang="ts">
// The tiles of one dashboard, and what moves them. While one is held, the page shows where it will
// land, and it is saved when it is put down.
import type { Json } from "@mixion/core";
import Icon from "@mixion/ui/Icon.vue";
import type { ObjectItem } from "@mixion/ui/lists";
import { computed, onMounted, onScopeDispose, ref, shallowRef } from "vue";
import { COLUMNS, type Grid, inOrder, narrowed, place, readGrid, without, writeCell } from "../shared/grid";
import { type Box, type Content, fitBox, GAP, gridOf, readFree, ROW } from "../shared/tiles";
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

const ids = computed(() => Object.keys(props.content.tiles ?? {}));
const savedGrid = computed(() => readGrid(ids.value, props.content.grid ?? {}));
const savedBoxes = computed(() => readFree(ids.value, props.content.free ?? {}, savedGrid.value));

/**
 * A free layout that was made on a wider page is drawn smaller, so that all of it can be seen. It
 * does not follow what is held, which would then move away from the pointer.
 */
const widest = computed(() => Math.max(0, ...Object.values(savedBoxes.value).map(({ x, w }) => x + w)));
const scale = computed(() => (isFree.value ? Math.min(1, width.value / Math.max(1, widest.value)) : 1));

interface Held {
  id: string;
  grid?: Grid;
  boxes?: Record<string, Box>;
}
/** How it would be if what is held were put down now. */
const held = shallowRef<Held | null>(null);
const boxes = computed(() => held.value?.boxes ?? savedBoxes.value);
const cells = computed(() => {
  const grid = props.content.look === "free" ? gridOf(savedBoxes.value) : (held.value?.grid ?? savedGrid.value);
  return isNarrow.value ? narrowed(grid, COLUMNS / 2) : grid;
});
/**
 * Also the order for the keyboard and for those who listen. It stays the same while a tile is held,
 * since an element that is moved in the page loses the focus.
 */
const order = computed(() => {
  if (isFree.value) return inOrder(gridOf(savedBoxes.value));
  return inOrder(isNarrow.value ? cells.value : savedGrid.value);
});

const columns = computed(() => (isNarrow.value ? COLUMNS / 2 : COLUMNS));
const column = computed(() => (width.value + GAP) / columns.value);
const places = computed<Record<string, Box>>(() => {
  if (isFree.value) return boxes.value;
  return Object.fromEntries(
    Object.entries(cells.value).map(([id, { x, y, w, h }]) => [
      id,
      { x: x * column.value, y: y * (ROW + GAP), w: w * column.value - GAP, h: h * (ROW + GAP) - GAP },
    ]),
  );
});
const height = computed(() => scale.value * Math.max(0, ...Object.values(places.value).map(({ y, h }) => y + h)));
const styleOf = (id: string) => {
  const { x, y, w, h } = places.value[id]!;
  const [left, top] = [x * scale.value, y * scale.value];
  return { transform: `translate(${left}px, ${top}px) scale(${scale.value})`, width: `${w}px`, height: `${h}px` };
};
/** What a plugin draws gets what is left below the name. */
const insideOf = (id: string) => Math.max(40, places.value[id]!.h - 62);

/** The place or the size, changed by this many pixels. */
function changed(id: string, part: "place" | "size", right: number, down: number): Held {
  const isPlace = part === "place";
  if (isFree.value) {
    const { x, y, w, h } = savedBoxes.value[id]!;
    const [across, along] = [right / scale.value, down / scale.value];
    // It stays inside the page.
    const most = Math.max(width.value, widest.value);
    const box = isPlace
      ? { x: Math.min(x + across, most - w), y: y + along, w, h }
      : { x, y, w: Math.min(w + across, most - x), h: h + along };
    return { id, boxes: { ...savedBoxes.value, [id]: fitBox(box) } };
  }
  const { x, y, w, h } = savedGrid.value[id]!;
  const across = Math.round(right / column.value);
  const along = Math.round(down / (ROW + GAP));
  const cell = isPlace ? { x: x + across, y: y + along, w, h } : { x, y, w: w + across, h: h + along };
  return { id, grid: place(savedGrid.value, id, cell) };
}
function save({ grid, boxes, id }: Held) {
  if (boxes) {
    if (String(writeCell(boxes[id]!)) !== String(writeCell(savedBoxes.value[id]!))) {
      emit("change", { free: { [id]: writeCell(boxes[id]!) } });
    }
    return;
  }
  const moved = Object.entries(grid!)
    .map(([id, cell]) => [id, writeCell(cell)] as const)
    .filter(([id, cell]) => String(cell) !== String(props.content.grid?.[id]));
  if (moved.length > 0) emit("change", { grid: Object.fromEntries(moved) });
}

/** A free layout begins as the grid looks on this page. Tiles that have a place in it already keep it. */
function choose(look: string) {
  const isNew = (id: string) => props.content.free?.[id]?.length !== 4;
  const begun = look === "free" && !isNarrow.value ? ids.value.filter(isNew) : [];
  const free = begun.map((id) => [id, writeCell(fitBox(places.value[id]!))]);
  emit("change", { look, ...(free.length > 0 && { free: Object.fromEntries(free) }) });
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
    held.value = changed(id, part, clientX - event.clientX, clientY - event.clientY);
  };
  const drop = ({ pointerId }: PointerEvent) => {
    if (pointerId !== event.pointerId) return;
    const last = held.value;
    stop!();
    if (last) save(last);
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
  const [across, along] = isFree.value ? [GAP, GAP] : [column.value, ROW + GAP];
  const part = event.shiftKey ? "size" : "place";
  let next = changed(id, part, arrow[0] * across, arrow[1] * along);
  // One step down changes nothing if the tile below is higher than that, so it goes past it.
  const isSame = () => next.grid && String(writeCell(next.grid[id]!)) === String(writeCell(savedGrid.value[id]!));
  for (let steps = 2; part === "place" && arrow[1] === 1 && isSame() && steps <= 12; steps++) {
    next = changed(id, part, 0, steps * along);
  }
  save(next);
}
function remove(id: string) {
  const left = Object.entries(without(savedGrid.value, id)).map(([other, cell]) => [other, writeCell(cell)]);
  emit("change", {
    tiles: { [id]: null },
    grid: { ...Object.fromEntries(left), [id]: null },
    free: { [id]: null },
  });
}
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
      :class="{ held: held?.id === id }"
      :data-tile="id"
      role="group"
      :aria-label="content.tiles![id]!.name || content.tiles![id]!.object || 'Graph'"
      :tabindex="isEditing ? 0 : undefined"
      :style="styleOf(id)"
      @pointerdown="grab(id, 'place', $event)"
      @keydown.self="onKey(id, $event)"
    >
      <Tile :tile="content.tiles![id]!" :dashboard :height="insideOf(id)" :inert="isEditing" />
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
  border-radius: 0.95rem;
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
  top: -0.6rem;
  right: -0.6rem;
  display: flex;
  gap: 0.25rem;
}
.actions button {
  min-height: 0;
  padding: 0.3rem;
  border-radius: 50%;
}
.corner {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 1.4rem;
  height: 1.4rem;
  border-radius: 0 0 0.95rem 0;
  background: linear-gradient(135deg, transparent 60%, var(--accent) 60%);
  cursor: nwse-resize;
  touch-action: none;
}
</style>
