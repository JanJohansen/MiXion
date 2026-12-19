<script setup lang="ts">
// Adds a tile, or changes one. What it looks like follows from the type of the object.
import type { Json, ResolvedType } from "@mixion/core";
import { useControls } from "@mixion/ui/controls";
import FormDialog from "@mixion/ui/FormDialog.vue";
import { useLists } from "@mixion/ui/lists";
import { newId } from "@mixion/ui/text";
import { computed, ref, watch } from "vue";
import { freeCell, readGrid, writeCell } from "../shared/grid";
import { boxBelow, type Content, FLOW_KINDS, isFlowKind, mainPorts, numberOuts, readFree, shownOuts, suggest, TAKEN } from "../shared/tiles";
import ObjectPicker from "./ObjectPicker.vue";

const props = defineProps<{
  content: Content;
  /** The tile that is changed. Without it, a new one is made. */
  tile?: string;
  save: (change: Record<string, Json>) => Promise<unknown>;
}>();
const emit = defineEmits<{ close: [] }>();

const { objects, types } = useLists();
const controls = useControls();
const hasArea = (type: ResolvedType) => controls?.bodies.value.has(type.id) ?? false;
const fits = (type: ResolvedType) =>
  hasArea(type) || shownOuts(type).length > 0 || Object.keys(mainPorts(type)).length > 0;

const was = props.tile ? props.content.tiles?.[props.tile] : undefined;
const KINDS = { object: "One thing", graph: "A graph", button: "A button for flows", text: "A text from a flow" };
const what = ref(was && (was.kind === "graph" || isFlowKind(was.kind)) ? was.kind : "object");
const isFlows = computed(() => isFlowKind(what.value));
const chosen = ref<string[]>(was?.object ? [was.object] : []);
const name = ref(was?.name ?? "");
const lines = ref<string[]>([...(was?.ports ?? [])]);
const hours = ref(was?.hours ?? 24);
const PERIODS = [
  [1, "1 hour"],
  [6, "6 hours"],
  [24, "24 hours"],
  [72, "3 days"],
  [168, "7 days"],
] as const;

const item = computed(() => objects.value.get(chosen.value[0] ?? ""));
const type = computed(() => types.value.get(item.value?.descriptor.type ?? ""));
const suggested = computed(() => type.value && suggest(type.value, hasArea(type.value)));
/** Empty for what fits the type. */
const port = ref(was?.kind === "value" && was.port !== suggested.value?.port ? (was.port ?? "") : "");
watch(chosen, () => (port.value = ""));
const outs = computed(() =>
  shownOuts(type.value!).map(([name, out]) => ({ port: `outs.${name}`, label: out.label ?? name })),
);
const isReady = computed(() => {
  if (isFlows.value) return name.value.trim() !== "";
  return what.value === "graph" ? lines.value.length > 0 : type.value !== undefined;
});

/** The port keeps its name when the tile gets another, so that no link is lost. */
function portFor(kind: keyof typeof FLOW_KINDS): string {
  if (was?.kind === kind && was.port) return was.port;
  const used = Object.values(props.content.tiles ?? {}).map(({ port = "" }) => port.split(".")[1]);
  return `${FLOW_KINDS[kind]}.${newId(name.value, (id) => TAKEN.includes(id) || used.includes(id), kind)}`;
}

function wanted(): { tile: Record<string, Json>; w: number; h: number } {
  if (what.value === "graph") return { tile: { kind: "graph", ports: lines.value, hours: hours.value }, w: 6, h: 4 };
  if (isFlowKind(what.value)) return { tile: { kind: what.value, port: portFor(what.value) }, w: 3, h: what.value === "button" ? 1 : 2 };
  const { kind, port: shown, w, h } = suggested.value!;
  const object = chosen.value[0]!;
  if (port.value) return { tile: { kind: "value", object, port: port.value }, w: 3, h: 2 };
  return { tile: { kind, object, ...(shown && { port: shown }) }, w, h };
}
function submit(): Promise<unknown> {
  const { tile, w, h } = wanted();
  const own = name.value.trim();
  const named = { ...tile, ...(own && { name: own }) };
  // What it had before and does not have now is removed.
  const cleared = { object: null, port: null, ports: null, hours: null, name: null };
  if (props.tile) return props.save({ tiles: { [props.tile]: { ...cleared, ...named } } });
  const tiles = props.content.tiles ?? {};
  const called = own || (what.value === "graph" ? "graph" : item.value!.descriptor.name);
  const id = newId(called, (id) => Object.hasOwn(tiles, id), "tile");
  const grid = readGrid(Object.keys(tiles), props.content.grid ?? {});
  const cell = freeCell(grid, w, h);
  const boxes = readFree(Object.keys(tiles), props.content.free ?? {}, grid);
  const isFree = props.content.look === "free";
  return props.save({
    tiles: { [id]: named },
    grid: { [id]: writeCell(cell) },
    ...(isFree && { free: { [id]: writeCell(boxBelow(boxes, cell)) } }),
  });
}
</script>

<template>
  <FormDialog
    :title="was ? 'Change the tile' : 'New tile'"
    :button="was ? 'Save' : 'Add'"
    :is-disabled="!isReady"
    :submit
    @close="emit('close')"
  >
    <div class="kinds" role="radiogroup" aria-label="What it shows">
      <label v-for="(title, kind) in KINDS" :key="kind"><input v-model="what" type="radio" :value="kind" /> {{ title }}</label>
    </div>
    <p v-if="isFlows" class="dim">
      Put this dashboard into a flow, as any other object.
      {{ what === "button" ? "The button is one of its events there." : "The text is one of its ins there, and shows what is linked to it." }}
    </p>
    <template v-else-if="what === 'graph'">
      <ObjectPicker key="graph" v-model="lines" :ports-of="numberOuts" is-many />
      <label>
        Show the last
        <select v-model="hours">
          <option v-for="[value, text] in PERIODS" :key="value" :value>{{ text }}</option>
        </select>
      </label>
    </template>
    <template v-else>
      <ObjectPicker key="object" v-model="chosen" :fits />
      <label v-if="type && outs.length > 0">
        Show
        <select v-model="port">
          <option value="">What fits it</option>
          <option v-for="out in outs" :key="out.port" :value="out.port">Only {{ out.label }}</option>
        </select>
      </label>
    </template>
    <label>
      Name
      <input v-model="name" type="text" :placeholder="isFlows ? (what === 'button' ? 'Such as Good night' : 'Such as Message') : what === 'graph' ? 'None' : (item?.descriptor.name ?? 'As the object')" />
    </label>
  </FormDialog>
</template>

<style scoped>
.kinds {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1.2rem;
}
</style>
