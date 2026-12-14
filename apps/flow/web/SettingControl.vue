<script setup lang="ts">
// A setting of a node in the draft. If links have not decided its type, it can be chosen here.
import { isVariable, type Json, type PortType, type ValueType } from "@mixion/core";
import { initialValue } from "@mixion/ui/text";
import ValueControl from "@mixion/ui/ValueControl.vue";
import { computed, ref } from "vue";

const props = defineProps<{ type: PortType; value: Json | undefined; label: string }>();
const emit = defineEmits<{ change: [value: Json] }>();

const KINDS: Record<string, ValueType> = {
  "on or off": { type: "boolean" },
  number: { type: "number" },
  text: { type: "string" },
  color: { type: "color" },
  other: { type: "any" },
};
const isFree = computed(() => isVariable(props.type) || props.type.type === "any");
const chosen = ref("");
const kind = computed(() => {
  if (chosen.value) return chosen.value;
  const { value } = props;
  if (value === undefined || value === null) return "";
  const kinds: Record<string, string> = { boolean: "on or off", number: "number", string: "text" };
  return kinds[typeof value] ?? "other";
});
const shownType = computed(() => (isFree.value ? KINDS[kind.value] : props.type));

function choose(event: Event) {
  chosen.value = (event.target as HTMLSelectElement).value;
  emit("change", chosen.value ? initialValue(KINDS[chosen.value]!) : null);
}
</script>

<template>
  <div class="setting">
    <select v-if="isFree" :value="kind" :aria-label="`The kind of value for ${label}`" @change="choose">
      <option value="">not set</option>
      <option v-for="(_, name) in KINDS" :key="name">{{ name }}</option>
    </select>
    <ValueControl v-if="shownType" :type="shownType" :value :label @change="emit('change', $event)" />
  </div>
</template>

<style scoped>
.setting {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}
.setting :deep(input[type="range"]) {
  width: 8rem;
}
.setting :deep(textarea) {
  width: 100%;
}
</style>
