<script setup lang="ts">
// The controls on a node (DESIGN 11.7). They only use its ports, so everything that happens here
// can also be done by a link, a program or another browser.
import type { CallPort, Json, Port } from "@mixion/core";
import type { ObjectItem } from "@mixion/ui/lists";
import { initialValue } from "@mixion/ui/text";
import InPort from "@mixion/ui/InPort.vue";
import ValueControl from "@mixion/ui/ValueControl.vue";
import { computed, shallowRef } from "vue";
import type { ControlPlace, Controls } from "./logic";
import LogView from "./LogView.vue";
import OutView from "./OutView.vue";

const props = defineProps<{
  controls: Controls;
  item: ObjectItem | undefined;
  /** Nothing is received while nobody can see the node. */
  isSeen: boolean;
  /** The diagram is so large on the screen that the entries of a log can be read. */
  isReadable: boolean;
  /** Height for those that can use it, besides what they have. */
  extra: number;
}>();
const emit = defineEmits<{ message: [text: string] }>();

const heightOf = ({ height, isLarge }: ControlPlace) =>
  isLarge ? height + props.extra / props.controls.others.filter(({ isLarge }) => isLarge).length : height;
const isOnline = computed(() => props.item?.descriptor.online ?? false);
const hint = computed(() => (isOnline.value ? undefined : "It can be used when the flow has been deployed and runs"));
const argsOf = ({ type }: ControlPlace) => Object.entries((type as CallPort).args);
const labelOf = ({ type, name }: ControlPlace) => type.label ?? name;

async function call({ name }: ControlPlace, args: Record<string, Json> = {}) {
  try {
    await props.item!.object.port(`calls.${name}`)(args);
    emit("message", "");
  } catch (error) {
    emit("message", (error as Error).message);
  }
}

// --- Calls with arguments ---

const typed = shallowRef<Record<string, Record<string, Json>>>({});
const valueOf = ({ port }: ControlPlace, name: string, type: Port) => typed.value[port]?.[name] ?? initialValue(type);
function setArg({ port }: ControlPlace, name: string, value: Json) {
  typed.value = { ...typed.value, [port]: { ...typed.value[port], [name]: value } };
}
const isText = (place: ControlPlace) => argsOf(place).length === 1 && argsOf(place)[0]![1].type === "string";

/** The text stays, so that it can be sent again, and is replaced by what is written next. */
function enter(place: ControlPlace, event: Event) {
  const field = event.target as HTMLInputElement;
  field.select();
  void call(place, { [argsOf(place)[0]![0]]: field.value });
}
function submit(place: ControlPlace) {
  const args = argsOf(place).map(([name, type]) => [name, valueOf(place, name, type as Port)] as const);
  void call(place, Object.fromEntries(args.filter(([, value]) => value !== null)));
}
</script>

<template>
  <!-- What is pressed here must not move the node, and the wheel must not zoom. -->
  <div class="controls" :title="hint">
    <div v-for="place in controls.others" :key="place.port" :style="{ height: `${heightOf(place)}px` }" class="control">
      <template v-if="place.kind === 'form'">
        <input
          v-if="isText(place)"
          type="text"
          :placeholder="argsOf(place)[0]![1].label ?? labelOf(place)"
          :aria-label="argsOf(place)[0]![1].label ?? labelOf(place)"
          :disabled="!isOnline"
          @pointerdown.stop
          @keydown.enter="enter(place, $event)"
        />
        <div v-else class="args" @pointerdown.stop>
          <ValueControl
            v-for="[name, type] in argsOf(place)"
            :key="name"
            :type
            :value="valueOf(place, name, type as Port)"
            :label="type.label ?? name"
            :disabled="!isOnline"
            @change="setArg(place, name, $event)"
          />
          <button type="button" :disabled="!isOnline" @click="submit(place)">{{ labelOf(place) }}</button>
        </div>
      </template>
      <div v-else-if="place.kind === 'in' && item" class="line" @pointerdown.stop>
        <span class="dim">{{ labelOf(place) }}</span>
        <InPort :object="item.object" :name="place.name" :type="place.type as Port" :online="isOnline" />
      </div>
      <div v-else-if="place.kind === 'log' && isOnline" class="large" @pointerdown.stop @wheel.stop>
        <!-- All entries are received, so not while many logs are shown and none can be read. The earlier ones come back. -->
        <p v-if="!isReadable" class="dim">Zoom in to see the entries.</p>
        <LogView v-else-if="isSeen" :key="item!.descriptor.id" :object="item!.object" port="ins.input" />
      </div>
      <OutView v-else-if="place.kind === 'out' && item" :object="item.object" :place :is-seen />
      <p v-else class="dim">Not running</p>
    </div>
    <div v-if="controls.buttons.length > 0" class="control buttons">
      <button
        v-for="place in controls.buttons"
        :key="place.port"
        type="button"
        :disabled="!isOnline"
        :title="place.type.description"
        @pointerdown.stop
        @click="call(place)"
      >
        {{ labelOf(place) }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.controls {
  padding: 4px 10px;
}
.control {
  padding: 2px 0;
  box-sizing: border-box;
}
.control:not(.buttons) {
  overflow: hidden;
}
.buttons {
  display: flex;
  gap: 6px;
  height: 34px;
}
.buttons button {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.control :deep(button),
.control :deep(input:not([type="range"], [type="checkbox"])),
.control :deep(select) {
  height: 28px;
  padding: 0 8px;
  font-size: 13px;
}
.control :deep(.switch) {
  height: 1.5rem;
  padding: 0;
}
input {
  width: 100%;
}
.args {
  display: grid;
  gap: 4px;
}
.line {
  display: flex;
  align-items: center;
  gap: 8px;
}
.large {
  height: 100%;
  padding: 4px 8px;
  border-radius: 0.4rem;
  background: var(--back);
  overflow: auto;
  overscroll-behavior: contain;
  user-select: text;
  cursor: auto;
  touch-action: pan-y;
}
.large :deep(ol) {
  max-height: none;
}
p {
  margin: 6px 0 0;
}
</style>
