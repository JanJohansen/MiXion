<script setup lang="ts">
// One node in the diagram. The sizes must be the same as in logic.ts.
import type { Json, ResolvedType } from "@mixion/core";
import { useValue } from "@mixion/sdk/vue";
import type { Body } from "@mixion/sdk/controls";
import { kindOf } from "@mixion/ui/kinds";
import type { ObjectItem } from "@mixion/ui/lists";
import PluginArea from "@mixion/ui/PluginArea.vue";
import { shortText } from "@mixion/ui/text";
import TypeIcon from "@mixion/ui/TypeIcon.vue";
import type { FlowNode } from "../shared/flow";
import { computed } from "vue";
import { type Controls, type Detail, HEADER_HEIGHT, heightOf, type Limits, type NodePorts, portKey, type PortPlace, ROW_HEIGHT, type Side, type Size, splitType } from "./logic";
import NodeControls from "./NodeControls.vue";
import PortValue from "./PortValue.vue";

const props = defineProps<{
  id: string;
  node: FlowNode;
  title: string;
  kind: string;
  type: ResolvedType | undefined;
  /** Of the offer to make one, if there is one. */
  category: string | undefined;
  /** The newest version of its type, if it has an older one. */
  newer: string | undefined;
  ports: NodePorts;
  /** What a port is for, see `hintOf`. */
  hint: (port: string) => string;
  size: Size;
  /** The least that it can have, which is also its height from the start. */
  least: Limits;
  controls: Controls;
  /** What a plugin shows on nodes of this type. */
  body: Body | undefined;
  details: Detail[];
  item: ObjectItem | undefined;
  isSelected: boolean;
  isChanged: boolean;
  problem: string | undefined;
  /** The ports with a link, see `portKey`. */
  linked: ReadonlySet<string>;
  /** While a link is being drawn: the ports that it can go to. */
  targets: ReadonlySet<string> | null;
  /** Where the link that is being drawn starts. */
  start: string | null;
}>();
const emit = defineEmits<{
  grab: [event: PointerEvent];
  port: [side: Side, end: string, event: PointerEvent | KeyboardEvent];
  move: [x: number, y: number];
  /** Its corner is being dragged. */
  corner: [event: PointerEvent];
  resize: [width: number, height: number];
  reset: [];
  details: [ports: string[], isShown: boolean];
  message: [text: string];
}>();

/** Its icon is filled while it is on. */
const { value: on } = useValue<Json>(() =>
  props.item?.descriptor.online && props.type?.outs.on?.type === "boolean" ? (props.item.object.port("outs.on") as never) : undefined,
);

/** Those with a link are always there. */
const optional = computed(() => props.details.filter(({ isLinked }) => !isLinked));
const hidden = computed(() => optional.value.filter(({ isShown }) => !isShown));
const hasControls = computed(() => props.controls.buttons.length + props.controls.others.length > 0);

/** The height that somebody has given it, for what can use it. */
const extra = computed(() => props.size.height - props.least.height);
const ARROWS: Record<string, [x: number, y: number]> = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] };
function onKey(event: KeyboardEvent) {
  const by = ARROWS[event.key];
  if (!by) return;
  event.preventDefault();
  if (event.shiftKey) emit("resize", ...by);
  else emit("move", ...by);
}

/** The node can be moved by what is shown there, but not by what can be used. */
function onArea(event: PointerEvent) {
  if ((event.target as Element).closest("button, input, select, textarea, a, label, [contenteditable]")) event.stopPropagation();
}

const SIDES: Side[] = ["to", "from"];
const endOf = (port: PortPlace) => `${props.id}.${port.name}`;
const keyOf = (side: Side, port: PortPlace) => portKey(side, endOf(port));

/** The setting of an input without a link, for while the flow does not run. */
function setting({ name, type }: PortPlace): Json | undefined {
  return (props.node.ins?.[name] as Json | undefined) ?? (type as { default?: Json } | undefined)?.default;
}
</script>

<template>
  <section
    class="node"
    :class="[`kind-${kindOf(type, category)}`, { selected: isSelected, wrong: problem, offline: node.object && !item?.descriptor.online }]"
    :style="{ width: `${size.width}px`, height: `${size.height}px` }"
    :aria-label="title"
    :data-node="id"
    tabindex="0"
    @pointerdown="$emit('grab', $event)"
    @keydown.self="onKey"
  >
    <header :style="{ height: `${HEADER_HEIGHT}px` }">
      <TypeIcon class="type" :type :category :filled="on === true" />
      <strong>{{ title }}</strong>
      <small>
        {{ kind }}
        <span v-if="newer" class="newer" :title="`Version ${splitType(newer).version} is available`">
          v{{ splitType(newer).version }} is available
        </span>
      </small>
      <span v-if="problem" class="mark bad" :title="problem">!</span>
      <span v-else-if="isChanged" class="mark" title="Not deployed yet" />
    </header>
    <div v-for="side in SIDES" :key="side" class="ports" :class="[side, { alone: ports[side === 'to' ? 'from' : 'to'].length === 0 }]">
      <div v-for="port in ports[side]" :key="port.name" class="port" :style="{ height: `${ROW_HEIGHT}px` }" :title="hint(port.port)">
        <button
          type="button"
          class="dot"
          :class="{
            linked: linked.has(keyOf(side, port)),
            action: port.port.startsWith('events.') || port.port.startsWith('calls.'),
            fits: targets?.has(keyOf(side, port)),
            faded: targets && !targets.has(keyOf(side, port)) && start !== keyOf(side, port),
            start: start === keyOf(side, port),
          }"
          :data-end="endOf(port)"
          :data-side="side"
          :aria-label="`${side === 'from' ? 'Link from' : 'Link to'} ${title}, ${port.name}`"
          @pointerdown.stop="$emit('port', side, endOf(port), $event)"
          @keydown.enter.stop.prevent="$emit('port', side, endOf(port), $event)"
        />
        <span class="name">{{ port.name }}</span>
        <template v-if="port.type">
          <PortValue v-if="item?.descriptor.online" :object="item.object" :port />
          <span v-else-if="side === 'to' && node.create && !linked.has(keyOf(side, port))" class="value">
            {{ shortText(port.type, setting(port)) }}
          </span>
        </template>
      </div>
    </div>
    <div class="below" :style="{ top: `${heightOf(ports)}px` }">
      <button
        v-if="optional.length > 0"
        type="button"
        class="more"
        @pointerdown.stop
        @click="hidden.length > 0
          ? $emit('details', hidden.map(({ port }) => port), true)
          : $emit('details', optional.map(({ port }) => port), false)"
      >
        {{ hidden.length > 0 ? `${hidden.length} more` : "fewer" }}
      </button>
      <NodeControls v-if="hasControls" :controls :item :extra="body ? 0 : extra" @message="$emit('message', $event)" />
      <div v-if="body" class="own" @pointerdown="onArea">
        <PluginArea v-if="item?.descriptor.online" :body :object="item.object" :extra />
        <p v-else class="dim" :style="{ height: `${body.height + extra}px` }">It is shown when the flow has been deployed and runs.</p>
      </div>
    </div>
    <span
      class="corner"
      :class="{ sideways: !least.canGrow }"
      title="Drag to change the size, or press Shift and an arrow. Double-click for the normal size"
      @pointerdown.stop="$emit('corner', $event)"
      @dblclick.stop="$emit('reset')"
    />
  </section>
</template>

<style scoped>
/* The space around it is AREA_SPACE in logic.ts. */
.own {
  padding: 6px 10px;
}
.own > p {
  display: grid;
  place-content: center;
  font-size: 0.8rem;
  text-align: center;
}
.node {
  position: absolute;
  background: var(--panel);
  border-radius: 0.6rem;
  box-shadow:
    0 0 0 1px var(--line),
    0 1px 4px rgb(0 0 0 / 0.12);
  cursor: grab;
  user-select: none;
  touch-action: none;
  font-size: 13px;
  line-height: 1.3;
}
.node:hover {
  box-shadow:
    0 0 0 1px var(--dim),
    0 1px 4px rgb(0 0 0 / 0.12);
}
.node.wrong {
  box-shadow: 0 0 0 1.5px var(--bad);
}
.node.selected {
  box-shadow: 0 0 0 2px var(--accent);
}
header {
  position: relative;
  padding: 7px 26px 0 44px;
  border-radius: 0.6rem 0.6rem 0 0;
  overflow: hidden;
  white-space: nowrap;
}
header {
  background: color-mix(in srgb, var(--kind) 8%, transparent);
}
.type {
  --type-icon: 27px;
  position: absolute;
  top: 8px;
  left: 9px;
}
.offline .type {
  filter: grayscale(1);
}
header strong,
header small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
}
header small {
  color: var(--dim);
  font-size: 11px;
}
.newer {
  color: var(--warn);
}
.corner {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 16px;
  height: 16px;
  border-radius: 0 0 0.6rem 0;
  background: linear-gradient(135deg, transparent 55%, var(--dim) 55% 62%, transparent 62% 74%, var(--dim) 74% 81%, transparent 81%);
  opacity: 0;
  cursor: nwse-resize;
  touch-action: none;
}
.corner.sideways {
  cursor: ew-resize;
}
.node:hover > .corner,
.node:focus > .corner,
.selected > .corner {
  opacity: 0.8;
}
.offline header strong {
  color: var(--dim);
}
.mark {
  position: absolute;
  top: 10px;
  right: 10px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--warn);
}
.mark.bad {
  top: 8px;
  width: 16px;
  height: 16px;
  background: var(--bad);
  color: var(--panel);
  font-size: 12px;
  font-weight: 700;
  line-height: 16px;
  text-align: center;
}
.ports {
  position: absolute;
  top: 46px;
  width: 50%;
}
.ports.from {
  right: 0;
}
.ports.alone {
  width: 100%;
}
.below {
  position: absolute;
  left: 0;
  right: 0;
}
.more {
  display: block;
  width: 100%;
  height: 24px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--dim);
  font-size: 11px;
}
.more:hover {
  color: var(--accent);
}
.port {
  position: relative;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 4px 0 12px;
}
.from .port {
  flex-direction: row-reverse;
  padding: 0 12px 0 4px;
}
.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.port :deep(.value) {
  flex: none;
  max-width: 62px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dim);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.dot {
  position: absolute;
  left: -7px;
  width: 14px;
  height: 14px;
  padding: 0;
  border: 2px solid var(--dim);
  border-radius: 50%;
  background: var(--panel);
  cursor: crosshair;
  touch-action: none;
}
.from .dot {
  left: auto;
  right: -7px;
}
/* A larger area to hit, also with a finger. */
.dot::after {
  content: "";
  position: absolute;
  inset: -8px;
}
.dot.action {
  border-radius: 3px;
}
.dot.linked {
  background: var(--dim);
}
.dot:hover,
.dot.fits,
.dot.start {
  border-color: var(--accent);
}
.dot.fits,
.dot.start {
  background: var(--accent);
}
.dot.faded {
  opacity: 0.25;
}
</style>
