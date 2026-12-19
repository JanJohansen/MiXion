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
import { FLOW_KINDS, isFlowKind, type TileContent } from "../shared/tiles";
import GraphTile from "./GraphTile.vue";
import MainInput from "./MainInput.vue";
import { useMainControls } from "./main-controls";
import ScenesTile from "./ScenesTile.vue";
import TalkTile from "./TalkTile.vue";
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
const isOnline = computed(() => item.value?.descriptor.online ?? false);
const category = computed(() => [...offers.value.values()].find((offer) => offer.type === type.value?.id)?.category);
const kind = computed(() => kindOf(type.value, category.value));
const icon = computed(() => props.tile.icon || iconOf(type.value, kind.value));
const name = computed(() => props.tile.name || item.value?.descriptor.name || "");

const { ports, isOn, setToggle, setType, setting, setSetting, press, problem: controlProblem } = useMainControls(() => ({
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
  <div class="tile" :class="[`kind-${kind}`, { lit: isOn, offline: flowKind ? !isReady : !isOnline && tile.kind !== 'graph' }]">
    <button v-if="flowKind === 'button'" type="button" class="whole" :disabled="!isReady" @click="pressButton">
      <Icon :name="tile.icon || 'hand-tap'" />{{ tile.name }}
    </button>
    <header v-else-if="flowKind === 'text'">
      <Icon :name="tile.icon || 'text-t'" />
      <strong>{{ tile.name }}</strong>
    </header>
    <header v-else-if="tile.kind === 'graph'">
      <Icon :name="tile.icon || 'chart-line'" />
      <strong>{{ tile.name || "Graph" }}</strong>
    </header>
    <header v-else>
      <Icon :name="icon" :filled="isOn" />
      <strong>{{ name || tile.object }}</strong>
      <button
        v-if="ports.toggle"
        type="button"
        role="switch"
        class="switch"
        :aria-checked="isOn"
        :aria-label="name"
        :disabled="!isOnline"
        @click="setToggle(!isOn)"
      />
    </header>
    <GraphTile v-if="tile.kind === 'graph'" :ports="tile.ports ?? []" :hours="tile.hours ?? 24" />
    <p v-else-if="flowKind === 'text'" class="text">{{ messageText }}</p>
    <p v-else-if="!flowKind && !item" class="dim">It is not there, or you may not see it.</p>
    <p v-else-if="!flowKind && !isOnline" class="dim">Offline</p>
    <ScenesTile v-else-if="tile.kind === 'scenes'" :object="item!.object" />
    <TalkTile v-else-if="tile.kind === 'talk'" :agent="tile.object!" :name />
    <PluginArea v-else-if="tile.kind === 'area' && body" :body :object="item!.object" :extra="height - body.height" />
    <VideoTile v-else-if="isVideo" :object="item!.object" :port="shown" />
    <template v-else-if="!flowKind">
      <label v-if="setType" class="line">
        <MainInput :type="setType" :value="setting" :label="`${setType.label ?? ports.set} of ${name}`" :disabled="!isOnline" @set="setSetting" />
      </label>
      <button v-if="ports.press" type="button" :disabled="!isOnline" @click="press">Press</button>
      <p
        v-if="shownType && !(setType && ports.toggle)"
        class="big"
        :class="{ stale }"
        :title="stale ? 'This may not be true any more' : undefined"
      >
        {{ text.text }} <small>{{ text.unit }}</small>
      </p>
    </template>
    <p v-if="trouble" class="problem" role="alert">{{ trouble }}</p>
  </div>
</template>

<style scoped>
.tile {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  justify-content: space-between;
  height: 100%;
  padding: 0.75rem 0.9rem;
  overflow: hidden;
  border-radius: 0.95rem;
  background: var(--panel);
  box-shadow: 0 0 0 1px var(--line);
}
.lit {
  background: color-mix(in srgb, var(--kind) 14%, var(--panel));
}
header {
  --icon: 1.4rem;
  display: flex;
  gap: 0.55rem;
  align-items: center;
  min-height: 1.6rem;
  color: var(--dim);
}
.lit header .icon {
  color: var(--kind);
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
.offline strong {
  color: var(--dim);
}
.switch {
  --accent: var(--kind);
  flex: none;
}
.whole {
  display: flex;
  flex: 1;
  gap: 0.5rem;
  align-items: center;
  justify-content: center;
  margin: -0.75rem -0.9rem;
  border: 0;
  border-radius: inherit;
  background: none;
  color: var(--text);
  font-size: 1.05rem;
  font-weight: 600;
}
.whole:active {
  background: color-mix(in srgb, var(--accent) 18%, transparent);
}
.text {
  flex: 1;
  overflow: auto;
  font-size: 1.15rem;
  white-space: pre-line;
}
.line {
  display: flex;
}
.big {
  overflow: hidden;
  font-size: 1.75rem;
  line-height: 1.1;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.big small {
  color: var(--dim);
  font-size: 0.95rem;
}
.stale {
  color: var(--dim);
}
</style>
