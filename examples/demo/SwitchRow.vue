<script setup lang="ts">
import type { DefinitionOf, Descriptor, RemoteObject } from "@mixion/sdk";
import { useHub, useValue } from "@mixion/sdk/vue";

const props = defineProps<{
  object: RemoteObject<DefinitionOf<"Switchable@1">>;
  descriptor: Descriptor;
}>();

const { value: isOn, stale } = useValue(() => props.object.outs.on);
// The same object seen as a lamp, if it is one.
const isLamp = props.descriptor.lineage.includes("Lamp@1");
const lamp = useHub().object(props.object.id, "Lamp@1");
const { value: brightness } = useValue(() => (isLamp ? lamp.outs.brightness : undefined), { maxHz: 20 });

const setBrightness = (event: Event) =>
  lamp.ins.brightness.set(Number((event.target as HTMLInputElement).value));
</script>

<template>
  <tr :class="{ stale: stale || !descriptor.online }">
    <td>
      <label>
        <input
          type="checkbox"
          :checked="isOn ?? false"
          :disabled="!descriptor.online"
          @change="object.ins.on.set(!isOn)"
        />
        {{ descriptor.name }}
      </label>
      <small>{{ object.id }}{{ descriptor.online ? "" : " (offline)" }}</small>
    </td>
    <td>
      <template v-if="isLamp">
        <input
          type="range"
          aria-label="Brightness"
          :value="brightness ?? 0"
          :disabled="!descriptor.online"
          @input="setBrightness"
        />
        {{ brightness }} %
      </template>
    </td>
    <td>
      <button v-if="isLamp && object.has('calls.identify')" @click="lamp.calls.identify()">Blink</button>
    </td>
  </tr>
</template>

<style scoped>
td {
  padding: 0.4rem 1rem 0.4rem 0;
}
small {
  display: block;
  opacity: 0.6;
}
.stale {
  opacity: 0.5;
}
</style>
