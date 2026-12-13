<script setup lang="ts">
import type { CallPort, Json } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { computed, ref, shallowRef } from "vue";
import { initialValue } from "../logic";
import ValueControl from "../values/ValueControl.vue";
import ValueView from "../values/ValueView.vue";

const props = defineProps<{ object: RemoteObject; name: string; type: CallPort; online: boolean }>();

const args = shallowRef<Record<string, Json>>(
  Object.fromEntries(Object.entries(props.type.args).map(([name, field]) => [name, initialValue(field)])),
);
const isRunning = ref(false);
const problem = ref("");
const result = shallowRef<Json | null>(null);
const hasResult = computed(() => Object.keys(props.type.result).length > 0);

async function call() {
  isRunning.value = true;
  problem.value = "";
  result.value = null;
  // What is not set is left out, and is then missing or has its default.
  const given = Object.fromEntries(Object.entries(args.value).filter(([, value]) => value !== null));
  try {
    result.value = await props.object.port(`calls.${props.name}`)(given);
  } catch (error) {
    problem.value = (error as Error).message;
  } finally {
    isRunning.value = false;
  }
}
</script>

<template>
  <!-- A div and not a form, since controls for JSON are forms. -->
  <div class="call">
    <div v-for="(field, key) in type.args" :key="key" class="arg" :title="field.description">
      <span class="dim">{{ field.label ?? key }}</span>
      <ValueControl
        :type="field"
        :value="args[key]"
        :label="field.label ?? String(key)"
        @change="args = { ...args, [key]: $event }"
      />
    </div>
    <button type="button" :disabled="!online || isRunning" @click="call">
      {{ isRunning ? "Calling…" : "Call" }}
    </button>
  </div>
  <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  <div v-else-if="result !== null" role="status">
    <ValueView v-if="hasResult" :type="{ type: 'struct', fields: type.result }" :value="result" />
    <span v-else class="dim">Done</span>
  </div>
</template>

<style scoped>
.call {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 0.6rem 1.2rem;
}
.arg {
  display: grid;
  gap: 0.15rem;
  justify-items: start;
}
</style>
