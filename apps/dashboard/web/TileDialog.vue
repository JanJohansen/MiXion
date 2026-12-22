<script setup lang="ts">
// Adds a tile, or changes one. What it looks like follows from the type of the object.
import type { Json, ResolvedType } from "@mixion/core";
import { useControls } from "@mixion/ui/controls";
import FormDialog from "@mixion/ui/FormDialog.vue";
import { useLists } from "@mixion/ui/lists";
import { newId } from "@mixion/ui/text";
import { computed, ref, watch } from "vue";
import { changesTo, PAGE, panelOf, panelsIn, placeNew, putIn } from "../shared/layout";
import { canShow, type Content, isFlowKind, newPort, numberOuts, shownOuts, SIZES, suggest, type TileContent } from "../shared/tiles";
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
const fits = (type: ResolvedType) => hasArea(type) || canShow(type);

const was = props.tile ? props.content.tiles?.[props.tile] : undefined;
const KINDS = { object: "One object", graph: "A graph", button: "A button for flows", text: "A text from a flow", panel: "A panel with other tiles" };
const what = ref(was && (was.kind === "graph" || was.kind === "panel" || isFlowKind(was.kind)) ? was.kind : "object");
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
const panels = computed(() => panelsIn(props.content).filter((id) => id !== props.tile));
const panel = ref(props.tile ? panelOf(props.content, props.tile) : PAGE);
const placeholder = computed(() => {
  const examples: Record<string, string> = { button: "Such as Good night", text: "Such as Message", panel: "Such as All the lamps", graph: "None" };
  return examples[what.value] ?? item.value?.descriptor.name ?? "As the object";
});
const isReady = computed(() => {
  if (isFlows.value || what.value === "panel") return name.value.trim() !== "";
  return what.value === "graph" ? lines.value.length > 0 : type.value !== undefined;
});

function wanted(): { tile: Record<string, Json>; w: number; h: number } {
  if (what.value === "graph") return { tile: { kind: "graph", ports: lines.value, hours: hours.value }, ...SIZES.graph };
  if (what.value === "panel") return { tile: { kind: "panel" }, ...SIZES.panel };
  if (isFlowKind(what.value)) {
    const port = was?.kind === what.value && was.port ? was.port : newPort(what.value, name.value, props.content.tiles ?? {});
    return { tile: { kind: what.value, port }, ...SIZES[what.value] };
  }
  const { kind, port: shown, w, h } = suggested.value!;
  const object = chosen.value[0]!;
  if (port.value) return { tile: { kind: "value", object, port: port.value }, ...SIZES.value };
  return { tile: { kind, object, ...(shown && { port: shown }) }, w, h };
}
function submit(): Promise<unknown> {
  const { tile, w, h } = wanted();
  const own = name.value.trim();
  const named = { ...tile, ...(own && { name: own }) };
  const wantedPanel = what.value === "panel" ? PAGE : panel.value;
  const { content } = props;
  const tiles = content.tiles ?? {};
  if (props.tile) {
    const { icon, panel: before } = was!;
    const changed = { ...named, ...(icon && { icon }), ...(before && what.value !== "panel" && { panel: before }) } as unknown as TileContent;
    return props.save(changesTo(content, putIn({ ...content, tiles: { ...tiles, [props.tile]: changed } }, props.tile, wantedPanel)));
  }
  const called = own || (what.value === "graph" ? "graph" : item.value!.descriptor.name);
  const id = newId(called, (id) => Object.hasOwn(tiles, id), "tile");
  const { cell, box } = placeNew(content, w, h, wantedPanel);
  const placed = { ...named, ...(wantedPanel !== PAGE && { panel: wantedPanel }) };
  return props.save({ tiles: { [id]: placed }, grid: { [id]: cell }, ...(box && { free: { [id]: box } }) });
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
      {{ what === "button" ? "The button is one of its events there." : "The text is one of its inputs there, and shows what is linked to it." }}
    </p>
    <p v-else-if="what === 'panel'" class="dim">
      It opens and closes when somebody presses its name. Drag tiles into it, or choose it in the form of a tile.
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
      <input v-model="name" type="text" :placeholder />
    </label>
    <label v-if="what !== 'panel' && panels.length > 0">
      Where
      <select v-model="panel">
        <option :value="PAGE">On the page</option>
        <option v-for="id in panels" :key="id" :value="id">In {{ content.tiles![id]!.name || id }}</option>
      </select>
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
