<script setup lang="ts">
// A control for a value of any type, chosen from the type (DESIGN 5.1).
import { checkValue, type Json, type PortType } from "@mixion/core";
import { computed, ref, watch } from "vue";
import { useLists } from "./lists";
import { toLocalInput } from "./text";

const props = defineProps<{ type: PortType; value: Json | undefined; disabled?: boolean; label: string; /** Also tells while somebody is typing. For forms, where nothing happens before it is saved. */ live?: boolean }>();
const emit = defineEmits<{ change: [value: Json] }>();

const { objects } = useLists();
/** A slider is of no use if each pixel is many values. */
const MOST_FOR_SLIDER = 10_000;
const isRange = computed(() => {
  if (props.type.type !== "number" && props.type.type !== "integer") return false;
  const { min = -Infinity, max = Infinity } = props.type;
  return max - min <= MOST_FOR_SLIDER;
});
const step = computed(() => {
  if (props.type.type === "integer") return props.type.step ?? 1;
  return props.type.type === "number" ? (props.type.step ?? "any") : "any";
});
/** Objects that a reference may point to. */
const targets = computed(() => {
  const { type } = props;
  if (type.type !== "ref") return [];
  return [...objects.value.values()].filter(
    ({ descriptor }) => type.of === undefined || descriptor.lineage.includes(type.of),
  );
});

// Values without a control of their own are edited as JSON, and are sent when they are valid.
/** A list of texts has one on each line, unless a text has several lines itself. */
const isLines = computed(() => {
  const { type, value } = props;
  if (type.type !== "list" || type.items.type !== "string") return false;
  return !Array.isArray(value) || !value.some((item) => String(item).includes("\n"));
});
const linesOf = (value: Json | undefined) => (Array.isArray(value) ? value.join("\n") : "");
const isJson = computed(() => ["list", "map", "any"].includes(props.type.type) || props.type.type[0] === "$");
const text = ref("");
const problem = ref("");
const isEdited = ref(false);
watch(
  () => props.value,
  (value) => {
    if (!isEdited.value) text.value = value === undefined ? "" : JSON.stringify(value, null, 2);
  },
  { immediate: true },
);
function applyJson() {
  let value: Json;
  try {
    value = JSON.parse(text.value);
  } catch (error) {
    problem.value = `This is not JSON: ${(error as Error).message}`;
    return;
  }
  const found = checkValue(props.type, value);
  problem.value = found ? `${found.path} ${found.message}` : "";
  if (found) return;
  isEdited.value = false;
  emit("change", value);
}

const inputValue = (event: Event) => (event.target as HTMLInputElement).value;
function setNumber(event: Event) {
  const value = inputValue(event);
  if (value !== "" && Number.isFinite(Number(value))) emit("change", Number(value));
}
/** Half a number, such as "1.0" on the way to "1.05", would be changed while it is typed. */
function typeNumber(event: Event) {
  if (props.live && String(Number(inputValue(event))) === inputValue(event)) setNumber(event);
}
function setTime(event: Event) {
  const value = inputValue(event);
  emit("change", value === "" ? null : new Date(value).getTime());
}
/** Empty lines are removed when somebody is done, and not while they write the next one. */
function typeLines(event: Event) {
  if (props.live) emit("change", inputValue(event).split("\n"));
}
function setLines(event: Event) {
  const lines = (event.target as HTMLTextAreaElement).value.split("\n").map((line) => line.trim());
  emit("change", lines.filter(Boolean));
}
function setField(name: string, value: Json) {
  const { [name]: _, ...rest } = (props.value ?? {}) as Record<string, Json>;
  emit("change", value === null ? rest : { ...rest, [name]: value });
}
</script>

<template>
  <button
    v-if="type.type === 'boolean'"
    type="button"
    role="switch"
    class="switch"
    :aria-checked="value === true"
    :aria-label="label"
    :disabled
    @click="emit('change', value !== true)"
  />

  <span v-else-if="type.type === 'number' || type.type === 'integer'" class="number">
    <input
      v-if="isRange"
      type="range"
      :aria-label="label"
      :min="type.min"
      :max="type.max"
      :step
      :value="value ?? type.min"
      :disabled
      @input="setNumber"
    />
    <input
      type="number"
      :aria-label="`${label}, as a number`"
      :min="type.min"
      :max="type.max"
      :step
      :value
      :disabled
      @input="typeNumber"
      @change="setNumber"
    />
    <span class="dim">{{ type.unit }}</span>
  </span>

  <select
    v-else-if="type.type === 'enum'"
    :aria-label="label"
    :value="value ?? ''"
    :disabled
    @change="emit('change', inputValue($event) || null)"
  >
    <option v-if="value === null || value === undefined" value="">not set</option>
    <option v-for="option in type.options" :key="option">{{ option }}</option>
  </select>

  <!-- It grows with its text. Enter is for being done, and Shift+Enter gives a new line. -->
  <textarea
    v-else-if="type.type === 'string' && !live && !type.maxLength"
    class="text"
    rows="1"
    :aria-label="label"
    :value="String(value ?? '')"
    :disabled
    @keydown.enter.exact.prevent="emit('change', inputValue($event))"
    @change="emit('change', inputValue($event))"
  />
  <input
    v-else-if="type.type === 'string'"
    type="text"
    :aria-label="label"
    :maxlength="type.maxLength"
    :value="value ?? ''"
    :disabled
    @input="live && emit('change', inputValue($event))"
    @change="emit('change', inputValue($event))"
  />

  <input
    v-else-if="type.type === 'time'"
    type="datetime-local"
    step="1"
    :aria-label="label"
    :value="toLocalInput((value ?? null) as number | null)"
    :disabled
    @change="setTime"
  />

  <input
    v-else-if="type.type === 'color'"
    type="color"
    :aria-label="label"
    :value="value ?? '#000000'"
    :disabled
    @change="emit('change', inputValue($event))"
  />

  <select
    v-else-if="type.type === 'ref'"
    :aria-label="label"
    :value="value ?? ''"
    :disabled
    @change="emit('change', inputValue($event) || null)"
  >
    <option value="">not set</option>
    <option v-if="value && !objects.has(String(value))" :value>{{ value }} (not found)</option>
    <option v-for="{ descriptor } in targets" :key="descriptor.id" :value="descriptor.id">
      {{ descriptor.name }} ({{ descriptor.id }})
    </option>
  </select>

  <div v-else-if="type.type === 'struct'" class="fields">
    <template v-for="(field, name) in type.fields" :key="name">
      <span>{{ field.label ?? name }}</span>
      <ValueControl
        :type="field"
        :value="(value as Record<string, Json> | null)?.[name] ?? field.default"
        :label="`${label}, ${field.label ?? name}`"
        :disabled
        :live
        @change="setField(String(name), $event)"
      />
    </template>
  </div>

  <textarea
    v-else-if="isLines"
    rows="3"
    spellcheck="false"
    :aria-label="`${label}, one on each line`"
    :value="linesOf(value)"
    :disabled
    @input="typeLines"
    @change="setLines"
  />

  <form v-else-if="isJson" class="json" @submit.prevent="applyJson">
    <textarea
      v-model="text"
      rows="4"
      spellcheck="false"
      :aria-label="`${label}, as JSON`"
      :disabled
      @input="isEdited = true"
    />
    <button v-if="isEdited" type="submit" :disabled>Apply</button>
    <p v-if="problem" class="problem">{{ problem }}</p>
  </form>
</template>

<style scoped>
.switch {
  position: relative;
  width: 2.6rem;
  height: 1.5rem;
  padding: 0;
  border-radius: 1rem;
  border: 1px solid var(--dim);
  background: transparent;
  transition: background 0.15s;
}
.switch::after {
  content: "";
  position: absolute;
  top: 50%;
  left: 0.2rem;
  width: 1rem;
  height: 1rem;
  border-radius: 50%;
  background: var(--dim);
  transform: translateY(-50%);
  transition: left 0.15s;
}
.switch[aria-checked="true"] {
  background: var(--accent);
  border-color: var(--accent);
}
.switch[aria-checked="true"]::after {
  left: 1.3rem;
  background: white;
}
.number {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
}
input[type="number"] {
  width: 6rem;
}
input[type="range"] {
  width: 11rem;
}
input[type="text"] {
  width: min(22rem, 100%);
}
.fields {
  display: grid;
  grid-template-columns: fit-content(min(14rem, 40vw)) minmax(0, 1fr);
  gap: 0.4rem 1rem;
  align-items: center;
}
.json {
  display: grid;
  gap: 0.4rem;
  justify-items: start;
}
textarea {
  width: 24rem;
  max-width: 100%;
  font-family: ui-monospace, monospace;
  font-size: 0.85rem;
}
textarea.text {
  field-sizing: content;
  width: min(22rem, 100%);
  min-width: 10rem;
  max-height: 16rem;
  resize: none;
  font: inherit;
}
</style>
