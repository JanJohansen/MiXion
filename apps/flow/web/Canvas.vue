<script setup lang="ts">
// The diagram: moving nodes, drawing links, and looking around.
import type { Json } from "@mixion/core";
import { computed, onMounted, onScopeDispose, reactive, ref, shallowRef, watch } from "vue";
import { type FlowContent, type FlowNode, isShared, linkTypesOf, refusalText, splitEnd, typeOfNode } from "../shared/flow";
import { SAME_SIDE } from "../shared/refusals";
import {
  anchor,
  type Change,
  colorOf,
  connect,
  controlsOf,
  curve,
  detailsOf,
  hintOf,
  isSameNode,
  kindOfEnd,
  linkedPorts,
  newerType,
  limitsOf,
  NODE_WIDTH,
  type NodePorts,
  obstacle,
  portKey,
  type Point,
  portsOf,
  positionOf,
  showDetails,
  type Side,
  type Size,
  sizeOf,
  toGrid,
  versionText,
  withPosition,
} from "./logic";
import LinkPath from "./LinkPath.vue";
import NodeCard from "./NodeCard.vue";
import type { PaletteItem } from "./Palette.vue";
import { type FlowObject, objectOf, titleOf, useStore } from "./store";

export interface Selection {
  nodes: readonly string[];
  links: readonly string[];
}

const props = defineProps<{
  flow: FlowObject;
  draft: FlowContent;
  active: FlowContent | null;
  isRunning: boolean;
  errors: Record<string, string>;
  selection: Selection;
}>();
const emit = defineEmits<{
  change: [change: Change];
  select: [selection: Selection];
  add: [item: PaletteItem, place: Point];
  message: [text: string];
}>();

const store = useStore();
const { around, lists } = store;

// --- What is shown ---

/** Where nodes are while they are being moved. The draft changes when they are put down. */
const moved = shallowRef<Record<string, Point>>({});
/** The node whose corner is being dragged. */
const resized = shallowRef<{ id: string; entry: number[] } | null>(null);
const placeOf = (id: string) => moved.value[id] ?? positionOf(props.draft, id);

const linked = computed(() => linkedPorts(props.draft, around));
/** What the links have decided about the types. */
const linkTypes = computed(() => linkTypesOf(props.draft, around));

/** Problems of the draft, and of the active flow where the draft is the same. */
function problemAt(place: string): string | undefined {
  return props.errors[`draft.${place}`] ?? props.errors[place];
}

function kindTextOf({ object, create = "" }: FlowNode, type = object): string {
  if (!object) return versionText(create);
  return isShared(type!) ? "Shared value" : type!;
}

const offers = computed(() => [...lists.offers.value.values()]);
const nodes = computed(() =>
  Object.entries(props.draft.nodes ?? {}).map(([id, node]) => {
    const item = objectOf(store, props.flow, props.draft, id);
    const type = typeOfNode(node, around);
    return {
      id,
      size: sizeOf(id, resized.value?.id === id ? { ...props.draft, layout: { [id]: resized.value.entry } } : props.draft, around),
      least: limitsOf(id, props.draft, around),
      hint: (port: string) => {
        const end = type && port ? { object: id, type, port } : undefined;
        return hintOf(type, port, end && linkTypes.value.typeOf(end), end && linkTypes.value.resultOf(end));
      },
      controls: controlsOf(type),
      body: type && store.controls.bodies.value.get(type.id),
      details: type ? detailsOf(id, props.draft, type) : [],
      node,
      item,
      title: titleOf(store, node, item) ?? id,
      kind: kindTextOf(node, item?.descriptor.type),
      type,
      category: offers.value.find((offer) => offer.type === type?.id)?.category,
      newer: node.create && newerType(node.create, offers.value),
      ports: portsOf(id, props.draft, around),
      problem: problemAt(`nodes.${id}`),
      isChanged: !isSameNode(node, props.active?.nodes?.[id]),
    };
  }),
);
const byId = computed(() => new Map(nodes.value.map((node) => [node.id, node])));

const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
function placeOfEnd(end: string, side: Side): Point {
  const { node, name } = splitEnd(end);
  const { ports, size } = byId.value.get(node) ?? { ports: { from: [], to: [] } as NodePorts };
  return add(placeOf(node), anchor(ports, name, side, size?.width));
}

const links = computed(() =>
  Object.entries(props.draft.links ?? {}).map(([id, { from, to }]) => {
    const [source, target] = [byId.value.get(splitEnd(from).node), byId.value.get(splitEnd(to).node)];
    const refOf = (node: typeof source, end: string, side: Side) => {
      const port = node?.ports[side].find(({ name }) => name === splitEnd(end).name)?.port;
      return node?.item && port ? { object: node.item.object, port } : undefined;
    };
    const [start, end] = [refOf(source, from, "from"), refOf(target, to, "to")];
    const real =
      start && end
        ? lists.linksByPort.value
            .get(`${end.object.id}#${end.port}`)
            ?.find((link) => link.from === `${start.object.id}#${start.port}`)
        : undefined;
    return {
      id,
      from,
      to,
      label: `${source?.title ?? "?"}, ${splitEnd(from).name} → ${target?.title ?? "?"}, ${splitEnd(to).name}`,
      kind: kindOfEnd(props.draft, from, "from", around),
      isOverridden: real?.overridden ?? false,
      problem: problemAt(`links.${id}`),
    };
  }),
);

// --- Looking around ---

const canvas = ref<HTMLElement>();
const view = reactive({ x: 40, y: 40, scale: 1 });
/** The values of ports cannot be read below this, so they are not received either. */
const READABLE_SCALE = 0.5;
const limit = (scale: number) => Math.min(2, Math.max(0.25, scale));

function toFlow(event: { clientX: number; clientY: number }): Point {
  const { left, top } = canvas.value!.getBoundingClientRect();
  return { x: (event.clientX - left - view.x) / view.scale, y: (event.clientY - top - view.y) / view.scale };
}
function zoomAt(x: number, y: number, factor: number) {
  const scale = limit(view.scale * factor);
  view.x = x - ((x - view.x) / view.scale) * scale;
  view.y = y - ((y - view.y) / view.scale) * scale;
  view.scale = scale;
}
function zoom(factor: number) {
  const { clientWidth, clientHeight } = canvas.value!;
  zoomAt(clientWidth / 2, clientHeight / 2, factor);
}
function onWheel(event: WheelEvent) {
  const { left, top } = canvas.value!.getBoundingClientRect();
  zoomAt(event.clientX - left, event.clientY - top, Math.exp(-event.deltaY / 600));
}
function fit() {
  const boxes = nodes.value.map(({ id, size }) => ({ ...placeOf(id), ...size }));
  const { clientWidth, clientHeight } = canvas.value!;
  if (boxes.length === 0) return Object.assign(view, { x: 40, y: 40, scale: 1 });
  const [left, top] = [Math.min(...boxes.map(({ x }) => x)), Math.min(...boxes.map(({ y }) => y))];
  const width = Math.max(...boxes.map(({ x, width }) => x + width)) - left;
  const height = Math.max(...boxes.map(({ y, height }) => y + height)) - top;
  const margin = 40;
  const scale = Math.min(1, limit(Math.min((clientWidth - 2 * margin) / width, (clientHeight - 2 * margin) / height)));
  Object.assign(view, {
    scale,
    x: (clientWidth - width * scale) / 2 - left * scale,
    y: (clientHeight - height * scale) / 2 - top * scale,
  });
}
onMounted(fit);
defineExpose({ middle: () => middle() });
function middle(): Point {
  const { left, top, width, height } = canvas.value!.getBoundingClientRect();
  const { x, y } = toFlow({ clientX: left + width / 2, clientY: top + height / 3 });
  return { x: x - NODE_WIDTH / 2, y };
}

// --- Moving nodes, the view, and the end of a new link ---

let stopDrag: (() => void) | null = null;
function drag(start: PointerEvent, onMove: (event: PointerEvent) => void, onEnd: (event: PointerEvent, isClick: boolean) => void) {
  stopDrag?.();
  let isClick = true;
  const move = (event: PointerEvent) => {
    if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 4) isClick = false;
    if (!isClick) onMove(event);
  };
  const end = (event: PointerEvent) => {
    stop();
    onEnd(event, isClick);
  };
  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    stopDrag = null;
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
  stopDrag = stop;
}
onScopeDispose(() => stopDrag?.());

function grabView(event: PointerEvent) {
  if (event.button > 1) return;
  const start = { x: view.x - event.clientX, y: view.y - event.clientY };
  drag(
    event,
    ({ clientX, clientY }) => Object.assign(view, { x: start.x + clientX, y: start.y + clientY }),
    (_, isClick) => {
      if (!isClick) return;
      drawing.value = null;
      emit("select", { nodes: [], links: [] });
    },
  );
}

function grabNode(id: string, event: PointerEvent) {
  if (event.button !== 0) return;
  const { nodes } = props.selection;
  const isMany = event.shiftKey || event.ctrlKey || event.metaKey;
  const selected = isMany
    ? nodes.includes(id)
      ? nodes.filter((other) => other !== id)
      : [...nodes, id]
    : nodes.includes(id)
      ? nodes
      : [id];
  emit("select", { nodes: selected, links: [] });
  const start = toFlow(event);
  const places = Object.fromEntries(selected.map((id) => [id, placeOf(id)]));
  drag(
    event,
    (event) => {
      const { x, y } = toFlow(event);
      const by = { x: x - start.x, y: y - start.y };
      moved.value = Object.fromEntries(
        Object.entries(places).map(([id, place]) => [id, { x: toGrid(place.x + by.x), y: toGrid(place.y + by.y) }]),
      );
    },
    () => putDown(),
  );
}
function putDown() {
  const layout = Object.fromEntries(Object.entries(moved.value).map(([id, place]) => [id, withPosition(props.draft, id, place) as Json]));
  if (Object.keys(layout).length > 0) emit("change", { layout });
  moved.value = {};
}
function moveSelected(id: string, x: number, y: number) {
  const ids = props.selection.nodes.includes(id) ? props.selection.nodes : [id];
  emit("change", { layout: Object.fromEntries(ids.map((id) => [id, withPosition(props.draft, id, add(placeOf(id), { x, y }))])) });
}

// --- The size of a node ---

const entryOf = (id: string, { width, height }: Size): number[] => {
  const { x, y } = placeOf(id);
  return [x, y, toGrid(width), toGrid(height)];
};
function grabCorner(id: string, event: PointerEvent) {
  if (event.button !== 0) return;
  const start = toFlow(event);
  const { size } = byId.value.get(id)!;
  drag(
    event,
    (event) => {
      const { x, y } = toFlow(event);
      resized.value = { id, entry: entryOf(id, { width: size.width + x - start.x, height: size.height + y - start.y }) };
    },
    () => {
      if (resized.value) saveSize(id);
      resized.value = null;
    },
  );
}
/** What was possible is saved, and not where the pointer ended. */
function saveSize(id: string) {
  const { x, y } = placeOf(id);
  const { width, height } = byId.value.get(id)!.size;
  emit("change", { layout: { [id]: [x, y, width, height] } });
}
/** With the keyboard. */
function changeSize(id: string, width: number, height: number) {
  const { size } = byId.value.get(id)!;
  resized.value = { id, entry: entryOf(id, { width: size.width + width, height: size.height + height }) };
  saveSize(id);
  resized.value = null;
}
/** As it was from the start. */
function resetSize(id: string) {
  const { x, y } = placeOf(id);
  emit("change", { layout: { [id]: [x, y] } });
}

// --- Drawing a link: drag from one port to another, or choose one and then the other ---

const drawing = shallowRef<{ side: Side; end: string; at: Point | null } | null>(null);

/** The ports that the new link fits. */
const targets = computed(() => {
  if (!drawing.value) return null;
  const { side, end } = drawing.value;
  const other: Side = side === "from" ? "to" : "from";
  const fitting = nodes.value.flatMap(({ id, ports }) =>
    ports[other]
      .map(({ name }) => `${id}.${name}`)
      .filter((candidate) => {
        const [from, to] = side === "from" ? [end, candidate] : [candidate, end];
        return obstacle(props.draft, from, to, around) === null;
      })
      .map((candidate) => portKey(other, candidate)),
  );
  return new Set(fitting);
});

function finish(side: Side, end: string) {
  const start = drawing.value!;
  drawing.value = null;
  if (start.side === side) return emit("message", SAME_SIDE);
  const [from, to] = side === "to" ? [start.end, end] : [end, start.end];
  const reason = obstacle(props.draft, from, to, around);
  if (reason) return emit("message", refusalText({ from, to }, reason));
  const change = connect(props.draft, from, to, around);
  if (change) emit("change", change);
}

function usePort(side: Side, end: string, event: PointerEvent | KeyboardEvent) {
  const isStart = drawing.value?.end === end && drawing.value.side === side;
  if (drawing.value && !isStart) return finish(side, end);
  if (isStart) return void (drawing.value = null);
  drawing.value = { side, end, at: null };
  if (!(event instanceof PointerEvent)) return;
  (event.target as Element).releasePointerCapture?.(event.pointerId);
  drag(
    event,
    (event) => (drawing.value = { side, end, at: toFlow(event) }),
    ({ clientX, clientY }, isClick) => {
      if (isClick) return; // The other end is chosen with a second click.
      const port = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-end]");
      if (port) finish(port.dataset.side as Side, port.dataset.end!);
      else drawing.value = null;
    },
  );
}
const followPointer = (event: PointerEvent) => {
  if (drawing.value && !stopDrag) drawing.value = { ...drawing.value, at: toFlow(event) };
};
const drawnPath = computed(() => {
  if (!drawing.value?.at) return "";
  const { side, end, at } = drawing.value;
  const start = placeOfEnd(end, side);
  return side === "from" ? curve(start, at) : curve(at, start);
});
const drawnKind = computed(() => drawing.value && kindOfEnd(props.draft, drawing.value.end, drawing.value.side, around));
watch(
  () => props.draft.nodes,
  (nodes) => {
    if (drawing.value && !nodes?.[splitEnd(drawing.value.end).node]) drawing.value = null;
  },
);

function selectLink(id: string, event: PointerEvent | KeyboardEvent) {
  const isMany = event.shiftKey || event.ctrlKey || event.metaKey;
  emit("select", isMany ? { ...props.selection, links: [...props.selection.links, id] } : { nodes: [], links: [id] });
}

function drop(event: DragEvent) {
  const text = event.dataTransfer?.getData("application/x-mixion-node");
  if (!text) return;
  const { x, y } = toFlow(event);
  emit("add", JSON.parse(text), { x: x - NODE_WIDTH / 2, y: y - 20 });
}
</script>

<template>
  <div
    ref="canvas"
    class="canvas"
    :class="{ drawing }"
    :style="{
      backgroundPosition: `${view.x}px ${view.y}px`,
      backgroundSize: `${20 * view.scale}px ${20 * view.scale}px`,
    }"
    @pointerdown.self="grabView"
    @pointermove="followPointer"
    @wheel.prevent="onWheel"
    @dragover.prevent
    @drop.prevent="drop"
    @keydown.esc="drawing = null"
  >
    <div class="layer" :style="{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }">
      <svg aria-label="Links">
        <LinkPath
          v-for="link in links"
          :key="link.id"
          v-bind="link"
          :path="curve(placeOfEnd(link.from, 'from'), placeOfEnd(link.to, 'to'))"
          :is-selected="selection.links.includes(link.id)"
          @select="selectLink(link.id, $event)"
        />
        <path v-if="drawnPath" :d="drawnPath" class="drawn" :data-kind="drawnKind" :style="{ stroke: colorOf(drawnKind ?? undefined) }" />
        <path v-if="drawnPath && drawnKind === 'call'" :d="drawnPath" class="drawn gap" />
      </svg>
      <NodeCard
        v-for="node in nodes"
        v-bind="node"
        :key="node.id"
        :style="{ left: `${placeOf(node.id).x}px`, top: `${placeOf(node.id).y}px` }"
        :is-selected="selection.nodes.includes(node.id)"
        :is-readable="view.scale >= READABLE_SCALE"
        :linked
        :targets
        :start="drawing && portKey(drawing.side, drawing.end)"
        :start-kind="drawnKind ?? undefined"
        @grab="grabNode(node.id, $event)"
        @port="usePort"
        @move="(x, y) => moveSelected(node.id, x, y)"
        @corner="grabCorner(node.id, $event)"
        @resize="(width, height) => changeSize(node.id, width, height)"
        @reset="resetSize(node.id)"
        @details="(ports, isShown) => emit('change', showDetails(draft, node.id, ports, isShown))"
        @message="emit('message', $event)"
      />
    </div>
    <p v-if="nodes.length === 0" class="hint dim">
      Choose a sensor, a node type or a lamp to the left, and then draw a line from one port to another.
    </p>
    <p v-if="drawing && !drawing.at" class="hint low">Choose the other end of the link, or press Esc.</p>
    <div class="zoom">
      <button type="button" aria-label="Zoom out" @click="zoom(1 / 1.25)">−</button>
      <button type="button" aria-label="Zoom in" @click="zoom(1.25)">+</button>
      <button type="button" @click="fit">Show all</button>
    </div>
  </div>
</template>

<style scoped>
.canvas {
  position: relative;
  /* Not hidden, since the browser would then scroll to a node that gets the focus. */
  overflow: clip;
  background-color: var(--back);
  background-image: radial-gradient(circle, var(--line) 1px, transparent 1px);
  touch-action: none;
  user-select: none;
  cursor: default;
}
.layer {
  position: absolute;
  transform-origin: 0 0;
  width: 0;
  height: 0;
}
svg {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: visible;
}
.drawn {
  fill: none;
  stroke-width: 2;
  pointer-events: none;
}
.drawn[data-kind="event"] {
  stroke-dasharray: 6 4;
}
.drawn[data-kind="stream"] {
  stroke-width: 5;
}
/* A double line, as in LinkPath. */
.drawn[data-kind="call"] {
  stroke-width: 6;
}
.drawn.gap {
  stroke: var(--back);
  stroke-width: 2.5;
}
.hint {
  position: absolute;
  top: 40%;
  left: 50%;
  max-width: 26rem;
  transform: translateX(-50%);
  text-align: center;
  pointer-events: none;
}
.hint.low {
  top: auto;
  bottom: 1rem;
  padding: 0.3rem 0.8rem;
  border-radius: 0.5rem;
  background: var(--panel);
}
.zoom {
  position: absolute;
  right: 0.75rem;
  bottom: 0.75rem;
  display: flex;
  gap: 0.3rem;
}
</style>
