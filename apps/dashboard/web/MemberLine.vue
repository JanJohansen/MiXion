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

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ changed: [values: Record<string, Json>] }>();

const { objects, types, offers } = useLists();
const item = computed(() => objects.value.get(props.id));
const type = computed(() => types.value.get(item.value?.descriptor.type ?? ""));
const isOffline = computed(() => !item.value?.descriptor.online);
const kind = computed(() => kindOf(type.value, [...offers.value.values()].find((offer) => offer.type === type.value?.id)?.category));
const name = computed(() => item.value?.descriptor.name ?? "");
const { ports, isOn, setToggle, setType, setting, setSetting, press, now, settled, problem } = useMainControls(() => ({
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
      <Icon :name="iconOf(type, kind)" :filled="isOn" />
      <span class="name" :class="{ dim: isOffline }" :title="name">{{ name }}</span>
      <span v-if="isOffline" class="dim">Offline</span>
      <template v-else>
        <MainInput v-if="setType" :type="setType" :value="setting" :label="`${setType.label ?? ports.set} of ${name}`" :disabled="false" @set="setSetting" @done="tell" />
        <button v-if="ports.press" type="button" @click="press">Press</button>
        <button v-if="ports.toggle" type="button" role="switch" class="switch" :aria-checked="isOn" :aria-label="name" @click="turn" />
      </template>
    </template>
  </li>
  <li v-if="problem" class="problem" role="alert">{{ problem }}</li>
</template>

<style scoped>
li {
  display: flex;
  gap: 0.6rem;
  align-items: center;
  min-height: 2.4rem;
}
.icon {
  flex: none;
  color: var(--dim);
}
.lit .icon {
  color: var(--kind);
}
.name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.switch {
  --accent: var(--kind);
  flex: none;
}
</style>
