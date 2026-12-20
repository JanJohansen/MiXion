<script setup lang="ts">
// One tile. It uses its object directly, with the permissions of whoever looks at the page.
import type { Json } from "@mixion/core";
import { useValue } from "@mixion/sdk/vue";
import { useControls } from "@mixion/ui/controls";
import Icon from "@mixion/ui/Icon.vue";
import { iconOf, kindOf } from "@mixion/ui/kinds";
import { type ObjectItem, useLists } from "@mixion/ui/lists";
import PluginArea from "@mixion/ui/PluginArea.vue";
import { formatNumber, portTypeOf, shortText } from "@mixion/ui/text";
import { computed, ref } from "vue";
import { isLamp } from "../shared/scenes";
import { FLOW_KINDS, isFlowKind, type TileContent } from "../shared/tiles";
import BigValue from "./BigValue.vue";
import GraphTile from "./GraphTile.vue";
import MainInput from "./MainInput.vue";
import { useMainControls } from "./main-controls";
import ScenesTile from "./ScenesTile.vue";
import TalkTile from "./TalkTile.vue";
import TileHead from "./TileHead.vue";
import TurnButton from "./TurnButton.vue";
import VideoTile from "./VideoTile.vue";

const props = defineProps<{
  tile: TileContent;
  /** Of the inside, for what a plugin draws. */
  height: number;
  /** The dashboard that has it. */
  dashboard: ObjectItem;
}>();

const { objects, types, offers } = useLists();
const item = computed(() => objects.value.get(props.tile.object ?? ""));
const type = computed(() => types.value.get(item.value?.descriptor.type ?? ""));
/** It is not there, or offline. A button, a text and a graph need no object of their own. */
const isWaiting = computed(() => !flowKind.value && props.tile.kind !== "graph" && !item.value?.descriptor.online);
const category = computed(() => [...offers.value.values()].find((offer) => offer.type === type.value?.id)?.category);
const kind = computed(() => kindOf(type.value, category.value));
const icon = computed(() => props.tile.icon || iconOf(type.value, kind.value));
const name = computed(() => props.tile.name || item.value?.descriptor.name || "");

const { ports, isOn, state, setToggle, setType, setting, setSetting, press, problem: controlProblem } = useMainControls(() => ({
  item: item.value,
  type: props.tile.kind === "object" ? type.value : undefined,
}));

const shown = computed(() => props.tile.port || (ports.value.show ? `outs.${ports.value.show}` : ""));
const shownType = computed(() => (type.value && shown.value ? portTypeOf(type.value, shown.value) : undefined));
const isVideo = computed(() => shownType.value?.type === "video");
const { value, stale } = useValue<Json>(() =>
  shownType.value && !isVideo.value && item.value ? (item.value.object.port(shown.value as "outs.on") as any) : undefined,
);
const text = computed(() => {
  if (typeof value.value !== "number" || shownType.value?.type === "time") {
    return { text: shortText(shownType.value, value.value), unit: "" };
  }
  const { unit = "" } = shownType.value as { unit?: string };
  return { text: formatNumber(Math.round(value.value * 10) / 10), unit };
});

// What a flow decides is a port of the dashboard. It is there a moment after the tile.
const flowKind = computed(() => (isFlowKind(props.tile.kind) ? props.tile.kind : undefined));
const portName = computed(() => props.tile.port?.split(".")[1] ?? "");
const isReady = computed(() => {
  const { type, online } = props.dashboard.descriptor;
  const ports = flowKind.value && types.value.get(type)?.[FLOW_KINDS[flowKind.value]];
  return online && ports !== undefined && Object.hasOwn(ports, portName.value);
});
const { value: message } = useValue<Json>(() =>
  flowKind.value === "text" && isReady.value ? (props.dashboard.object.port(props.tile.port as "ins.x") as any) : undefined,
);
const messageText = computed(() => {
  const given = message.value;
  if (typeof given === "string") return given;
  return typeof given === "number" ? formatNumber(Math.round(given * 10) / 10) : shortText(undefined, given);
});

const controls = useControls();
const body = computed(() => controls?.bodies.value.get(type.value?.id ?? ""));

const problem = ref("");
async function pressButton() {
  problem.value = "";
  const make = props.dashboard.object.port("calls.press" as never) as unknown as (args: object) => Promise<unknown>;
  await Promise.resolve(make({ button: portName.value })).catch((error: Error) => (problem.value = error.message));
}
const trouble = computed(() => problem.value || controlProblem.value);
</script>

<template>
  <div
    class="tile"
    :class="[`kind-${kind}`, { lit: isOn && !isWaiting, offline: flowKind ? !isReady : isWaiting }]"
  >
    <button v-if="flowKind === 'button'" type="button" class="whole plain" :disabled="!isReady" @click="pressButton">
      <span class="badge"><Icon :name="tile.icon || 'hand-tap'" /></span>
      <strong>{{ tile.name }}</strong>
    </button>
    <template v-else-if="flowKind === 'text'">
      <TileHead :icon="tile.icon || 'text-t'" :name="tile.name ?? ''" />
      <BigValue v-if="typeof message === 'number'" :text="messageText" />
      <p v-else class="text">{{ messageText }}</p>
    </template>
    <template v-else-if="tile.kind === 'graph'">
      <TileHead :icon="tile.icon || 'chart-line'" :name="tile.name || 'Graph'" />
      <GraphTile :ports="tile.ports ?? []" :hours="tile.hours ?? 24" />
    </template>
    <template v-else-if="isWaiting">
      <TileHead :icon :name="name || tile.object || ''" />
      <p class="dim why">{{ item ? "Offline" : "It is not there, or you may not see it." }}</p>
    </template>
    <ScenesTile v-else-if="tile.kind === 'scenes'" :object="item!.object" :icon :name />
    <TalkTile v-else-if="tile.kind === 'talk'" :agent="tile.object!" :icon :name />
    <template v-else-if="tile.kind === 'area' && body">
      <TileHead :icon :name />
      <PluginArea :body :object="item!.object" :extra="height - body.height" />
    </template>
    <VideoTile v-else-if="isVideo" :object="item!.object" :port="shown" :icon :name />
    <template v-else>
      <div v-if="ports.toggle" class="first">
        <TurnButton :icon :name :is-on="isOn" :state @turn="setToggle(!isOn)" />
        <button v-if="ports.press" type="button" class="touch press" @click="press">Press</button>
      </div>
      <TileHead v-else :icon :name>
        <span v-if="shownType && setType" class="beside" :class="{ stale }">{{ text.text }} {{ text.unit }}</span>
        <span v-else-if="state" class="beside">{{ state }}</span>
        <span v-if="stale && shownType" class="old" title="This may not be true any more"><Icon name="clock-counter-clockwise" /><span>Old value</span></span>
        <button v-if="ports.press && (setType || shownType)" type="button" class="touch press" @click="press">Press</button>
      </TileHead>
      <MainInput
        v-if="setType"
        class="set"
        :type="setType"
        :value="setting"
        :label="`${setType.label ?? ports.set} of ${name}`"
        :icon="isLamp(type) ? 'sun' : undefined"
        :disabled="false"
        @set="setSetting"
      />
      <BigValue v-else-if="shownType" :text="text.text" :unit="text.unit" :is-old="stale" />
      <button v-else-if="ports.press && !ports.toggle" type="button" class="touch only" @click="press">Press</button>
    </template>
    <p v-if="trouble" class="problem" role="alert">{{ trouble }}</p>
  </div>
</template>

<style scoped>
.tile {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  justify-content: space-between;
  height: 100%;
  padding: 0.85rem;
  overflow: hidden;
  border-radius: 1.25rem;
  background: var(--panel);
  box-shadow: inset 0 0 0 1px var(--line);
  container: tile / size;
}
.lit {
  background: color-mix(in srgb, var(--fill) 12%, var(--panel));
}
.offline :deep(strong) {
  color: var(--dim);
}
.whole {
  display: flex;
  flex: 1;
  gap: 0.75rem;
  align-items: center;
  justify-content: start;
  margin: -0.85rem;
  padding: 0 0.9rem 0 0.5rem;
  border-radius: inherit;
  text-align: left;
}
.whole .badge {
  color: var(--accent);
}
.whole strong {
  min-width: 0;
  overflow: hidden;
  font-weight: 550;
  text-overflow: ellipsis;
}
.dashboard .whole:active:enabled {
  background: var(--accent-subtle);
}
.text {
  flex: 1;
  padding: 0 0.25rem;
  overflow: auto;
  font-size: 1.15rem;
  white-space: pre-line;
}
.why {
  padding: 0 0.25rem;
}
.first {
  display: flex;
  flex: none;
  gap: 0.6rem;
  align-items: center;
}
.dashboard .press {
  flex: none;
  min-height: 2.75rem;
  padding: 0 0.9rem;
}
.only {
  flex: 1;
}
.set {
  flex: none;
}
.beside {
  flex: none;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.beside.stale {
  color: var(--dim);
}
.old {
  --icon: 1.15rem;
  display: flex;
  flex: none;
  gap: 0.3rem;
  align-items: center;
  color: var(--warn);
  font-size: 0.9rem;
}
@container tile (width < 190px) {
  .old > span:last-child {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .tile {
    transition: background 0.2s;
  }
}
</style>
