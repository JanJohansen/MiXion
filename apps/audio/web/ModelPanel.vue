<script setup lang="ts">
// One model: what it is doing, and its settings.
import type { Descriptor } from "@mixion/core";
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import { computed, ref } from "vue";

const { object, descriptor } = defineProps<{
  object: RemoteObject<DefinitionOf<"SpeechToTextModel@1" | "TextToSpeechModel@1" | "NoiseSuppressionModel@1">>;
  descriptor: Descriptor;
}>();
const { value: status } = useValue(() => object.outs.status);
const { value: error } = useValue(() => object.outs.error);
const { value: progress } = useValue(() => object.outs.progress);
const { value: needs } = useValue(() => object.outs.needs);
const { value: runsOn } = useValue(() => object.outs.runsOn);
const { value: priority } = useValue(() => object.ins.priority);
const { value: mode } = useValue(() => object.ins.mode);
const { value: stopAfter } = useValue(() => object.ins.stopAfter);

const STATUSES: Record<string, string> = {
  missing: "Not installed",
  installing: "Being installed",
  stopped: "Not running",
  starting: "Starting",
  ready: "Ready",
  error: "Failed",
};
const text = computed(() => (descriptor.online ? STATUSES[status.value ?? "stopped"] : "Its plugin is not running"));

const failure = ref("");
async function attempt(action: () => Promise<unknown>) {
  failure.value = "";
  try {
    await action();
  } catch (error) {
    failure.value = (error as Error).message;
  }
}
const numberIn = (event: Event) => Number((event.target as HTMLInputElement).value);
</script>

<template>
  <section class="panel" :data-model="descriptor.id">
    <header>
      <h3>{{ descriptor.name }}</h3>
      <span class="chip">{{ runsOn === "graphics" ? "graphics card" : "processor" }}</span>
      <span class="state" :class="{ good: status === 'ready' && descriptor.online }" role="status">{{ text }}</span>
    </header>
    <p v-if="error" :class="status === 'stopped' ? 'warn' : 'problem'">{{ error }}</p>
    <p v-if="status === 'installing'" class="dim">{{ progress }}</p>
    <div v-if="status === 'missing' && descriptor.online" class="row">
      <button type="button" class="main" @click="attempt(() => object.calls.install())">Install</button>
      <span class="dim">{{ needs }}</span>
    </div>
    <div class="row">
      <label class="row">
        Priority
        <input
          type="number"
          min="0"
          max="100"
          :value="priority"
          :disabled="!descriptor.online"
          @change="attempt(() => object.ins.priority.set(numberIn($event)))"
        />
      </label>
      <label class="row">
        Use it
        <select
          :value="mode"
          :disabled="!descriptor.online"
          @change="attempt(() => object.ins.mode.set(($event.target as HTMLSelectElement).value as 'auto'))"
        >
          <option value="auto">when it is needed</option>
          <option value="on">always keep it ready</option>
          <option value="off">never</option>
        </select>
      </label>
      <label v-if="mode === 'auto'" class="row">
        and stop it after
        <input
          type="number"
          min="0"
          :value="stopAfter"
          :disabled="!descriptor.online"
          @change="attempt(() => object.ins.stopAfter.set(numberIn($event)))"
        />
        minutes without use
      </label>
    </div>
    <p v-if="failure" class="problem" role="alert">{{ failure }}</p>
  </section>
</template>

<style scoped>
header {
  display: flex;
  gap: 0.75rem;
  align-items: center;
}
h3 {
  font-size: 1rem;
}
.state {
  margin-left: auto;
  color: var(--dim);
}
.good {
  color: var(--good);
}
input[type="number"] {
  width: 5rem;
}
</style>
