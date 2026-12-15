<script setup lang="ts">
// "Record this port": makes, changes or removes the rule of the Recorder for one port.
import type { Descriptor, PortType } from "@mixion/core";
import { computed, ref, watch } from "vue";
import { useLists } from "./lists";
import { describeLimits, describeSelection, useRecorder } from "./recorder";
import { isMoment } from "./recording";

const props = defineProps<{ descriptor: Descriptor; port: string; type: PortType }>();

const { objects } = useLists();
const { recorder, isOnline, rules, about, save, remove, forget } = useRecorder();
const isEvent = computed(() => isMoment(props.port, props.type));
const state = computed(() => about(props.descriptor, props.port));
/** Rules for a type, which are also about other objects. */
const wide = computed(() => state.value.found?.names.filter((name) => name !== state.value.own) ?? []);
const hasHistory = computed(() => props.descriptor.recorded.includes(props.port));
const problem = ref("");
const isBusy = ref(false);

const keepDays = ref(30);
const minInterval = ref(0);
const isForType = ref(false);
watch(
  () => state.value.own && rules.value[state.value.own],
  (rule) => {
    if (rule) ({ keepDays: keepDays.value, minInterval: minInterval.value } = rule);
  },
  { immediate: true },
);
const isChanged = computed(() => {
  const rule = state.value.own && rules.value[state.value.own];
  return !rule || rule.keepDays !== keepDays.value || rule.minInterval !== minInterval.value;
});

async function act(action: () => Promise<unknown>) {
  problem.value = "";
  isBusy.value = true;
  try {
    await action();
  } catch (error) {
    problem.value = (error as Error).message;
  } finally {
    isBusy.value = false;
  }
}
const submit = () =>
  act(() => {
    const { id, type, name } = props.descriptor;
    const [typeName = type] = type.split("@");
    const isWide = isForType.value && !state.value.own;
    const select = { port: props.port, object: isWide ? "" : id, type: isWide ? typeName : "", labels: {} };
    const title = `${isWide ? typeName : name} ${props.port.split(".")[1]}`;
    return save(state.value.own, { select, minInterval: minInterval.value || 0, keepDays: keepDays.value }, title);
  });
const deleteHistory = () => {
  if (confirm(`Delete the history of ${props.port} of ${props.descriptor.name}?`)) {
    void act(() => forget(props.descriptor.id, props.port));
  }
};
</script>

<template>
  <section v-if="recorder" aria-label="Recording">
    <p v-for="name in wide" :key="name">
      Recorded by the rule <b>{{ name }}</b> for
      {{ describeSelection(rules[name]!, (id) => objects.get(id)?.descriptor.name) }},
      {{ describeLimits(rules[name]!, isEvent) }}.
    </p>
    <p v-if="!state.found" class="dim">
      This port is not recorded{{ hasHistory ? " any more. What there is will be kept until its time is up" : "" }}.
    </p>
    <form @submit.prevent="submit">
      <label>Keep for <input v-model.number="keepDays" type="number" min="1" max="36500" required /> days</label>
      <label v-if="!isEvent">
        At most one value each <input v-model.number="minInterval" type="number" min="0" max="86400" step="any" /> seconds
      </label>
      <label v-if="!state.own && !descriptor.internal">
        <input v-model="isForType" type="checkbox" /> For every object of the type {{ descriptor.type.split("@")[0] }}
      </label>
      <button v-if="isChanged" type="submit" class="main" :disabled="isBusy || !isOnline">
        {{ state.own ? "Save" : wide.length > 0 ? "Record with other limits" : "Record this port" }}
      </button>
      <button v-if="state.own" type="button" :disabled="isBusy || !isOnline" @click="act(() => remove(state.own!))">
        Stop recording
      </button>
      <button v-if="hasHistory" type="button" class="quiet" :disabled="isBusy || !isOnline" @click="deleteHistory">
        Delete history
      </button>
    </form>
    <p v-if="!isOnline" class="dim">The Recorder is not running.</p>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  </section>
</template>

<style scoped>
section {
  display: grid;
  gap: 0.6rem;
}
form {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem 1rem;
  align-items: center;
}
input[type="number"] {
  width: 5.5rem;
}
</style>
