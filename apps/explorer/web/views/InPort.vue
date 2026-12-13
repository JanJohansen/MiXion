<script setup lang="ts">
import type { Json, Port } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import { computed, ref, shallowRef } from "vue";
import { useStore } from "../store";
import ValueControl from "../values/ValueControl.vue";

const props = defineProps<{ object: RemoteObject; name: string; type: Port; online: boolean }>();

const { linksByPort } = useStore();
const port = computed(() => props.object.port(`ins.${props.name}`));
const { value, stale } = useValue<Json>(() => port.value);
const isExclusive = computed(
  () => linksByPort.value.get(port.value.ref)?.some((link) => link.exclusive) ?? false,
);

/** What has been chosen here, until the hub has accepted it. */
const pending = shallowRef<{ value: Json } | null>(null);
const problem = ref("");
/** Changes with each refusal, so that the control shows the real value again. */
const refusals = ref(0);
let isSending = false;

/** A slider moves faster than values can be sent, so only the newest one waits. */
async function set(newValue: Json) {
  pending.value = { value: newValue };
  if (isSending) return;
  isSending = true;
  problem.value = "";
  try {
    let sent: { value: Json } | null = null;
    while (pending.value !== sent) {
      sent = pending.value;
      await port.value.set(sent!.value);
    }
  } catch (error) {
    problem.value = (error as Error).message;
    refusals.value++;
  } finally {
    pending.value = null;
    isSending = false;
  }
}

const shown = computed(() => (pending.value ? pending.value.value : value.value));
const canReset = computed(() => {
  const { default: standard } = props.type;
  return standard !== undefined && JSON.stringify(shown.value) !== JSON.stringify(standard);
});
</script>

<template>
  <div class="in">
    <ValueControl
      :key="refusals"
      :type
      :value="shown"
      :label="type.label ?? name"
      :disabled="!online || isExclusive"
      @change="set"
    />
    <button v-if="canReset && online && !isExclusive" type="button" class="quiet" @click="set(null)">
      Reset
    </button>
    <small v-if="stale" class="chip warn">stale</small>
  </div>
  <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
</template>

<style scoped>
.in {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  align-items: center;
}
</style>
