<script setup lang="ts">
// One member of a group, in the tile of the group (DESIGN 14.17). It uses the member directly, with the
// permissions of whoever looks at the page.
import type { Json } from "@mixion/core";
import Icon from "@mixion/ui/Icon.vue";
import { iconOf, kindOf } from "@mixion/ui/kinds";
import { useLists } from "@mixion/ui/lists";
import { computed, watch } from "vue";
import { isLamp } from "../shared/scenes";
import MainInput from "./MainInput.vue";
import { useMainControls } from "./main-controls";
import TurnButton from "./TurnButton.vue";

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ changed: [values: Record<string, Json>] }>();

const { objects, types, offers } = useLists();
const item = computed(() => objects.value.get(props.id));
const type = computed(() => types.value.get(item.value?.descriptor.type ?? ""));
const isOffline = computed(() => !item.value?.descriptor.online);
const kind = computed(() => kindOf(type.value, [...offers.value.values()].find((offer) => offer.type === type.value?.id)?.category));
const name = computed(() => item.value?.descriptor.name ?? "");
const { ports, isOn, state, setToggle, setType, setting, setSetting, press, now, settled, problem } = useMainControls(() => ({
  item: item.value,
  type: type.value,
}));

/** A lamp that was just turned on tells its brightness a moment later, and a slow one perhaps not at all. */
const ANSWER_MS = 3000;
const isDark = () => isLamp(type.value) && isOn.value && !setting.value;
const answered = () =>
  new Promise<void>((done) => {
    if (!isDark()) return done();
    const end = () => {
      clearTimeout(timer);
      stop();
      done();
    };
    const timer = setTimeout(end, ANSWER_MS);
    const stop = watch(isDark, end);
  });
async function tell() {
  await settled();
  await answered();
  if (!problem.value) emit("changed", now());
}
function turn() {
  void setToggle(!isOn.value);
  void tell();
}
</script>

<template>
  <li :class="[`kind-${kind}`, { lit: isOn }]" :data-member="id">
    <span v-if="!item" class="dim">{{ id }} is not there, or you may not see it.</span>
    <template v-else>
      <TurnButton v-if="ports.toggle && !isOffline" class="name" :icon="iconOf(type, kind)" :name :is-on="isOn" :state @turn="turn" />
      <span v-else class="name still">
        <span class="badge"><Icon :name="iconOf(type, kind)" /></span>
        <span class="dim" :title="name">{{ name }}</span>
      </span>
      <span v-if="isOffline" class="dim">Offline</span>
      <template v-else>
        <MainInput
          v-if="setType"
          :type="setType"
          :value="setting"
          :label="`${setType.label ?? ports.set} of ${name}`"
          :icon="isLamp(type) ? 'sun' : undefined"
          :disabled="false"
          is-small
          @set="setSetting"
          @done="tell"
        />
        <button v-if="ports.press" type="button" class="touch press" @click="press">Press</button>
      </template>
    </template>
  </li>
  <li v-if="problem" class="problem" role="alert">{{ problem }}</li>
</template>

<style scoped>
li {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  /* Two of them have room in a tile with four rows. */
  --high: 2.75rem;
  min-height: var(--high);
}
/* The bars of all lines begin at the same place. */
.name {
  flex: 0 1 46%;
}
.name:last-child {
  flex: 1;
}
.still {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  min-width: 0;
}
.still > .dim {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.press {
  padding: 0 1rem;
}
@container tile (width < 400px) {
  .name :deep(strong) {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    font-size: 0.94rem;
    line-height: 1.2;
    white-space: normal;
  }
  .name :deep(small) {
    display: none;
  }
}
</style>
