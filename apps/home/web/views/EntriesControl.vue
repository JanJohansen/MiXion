<script setup lang="ts">
// A setting with several things that have the same fields, such as servers with an address and a key
// (DESIGN 14.2).
import type { Json, Port } from "@mixion/core";
import { initialValue } from "@mixion/ui/text";
import ValueControl from "@mixion/ui/ValueControl.vue";
import { computed } from "vue";
import { type Entries, entriesToAdd, type PluginSettings, temporaryId } from "../logic";
import SecretInput from "./SecretInput.vue";

const props = defineProps<{
  name: string;
  type: Port;
  entries: Entries;
  /** All that has been changed in the form. A stored secret that will be removed is null there. */
  edited: Record<string, Json | null>;
  settings: PluginSettings;
  disabled: boolean;
}>();
const emit = defineEmits<{ change: [entries: Entries]; secret: [name: string, value: string | null] }>();

const fields = computed(() =>
  props.type.type === "map" && props.type.items.type === "struct" ? props.type.items.fields : {},
);
const isSecret = (field: string) => props.settings.secrets.includes(`${props.name}.${field}`);
const toAdd = computed(() => entriesToAdd(props.settings, props.name, props.entries));
const titleOf = (id: string) => String(props.entries[id]!.name || (id[0] === "+" ? "New" : id));

function set(id: string, field: string, value: Json) {
  emit("change", { ...props.entries, [id]: { ...props.entries[id], [field]: value } });
}
function setSecret(id: string, field: string, value: string | null) {
  const { [field]: _, ...rest } = props.entries[id]!;
  emit("change", { ...props.entries, [id]: value ? { ...rest, [field]: value } : rest });
  // Typing another one is enough to replace it.
  emit("secret", `${props.name}.${id}.${field}`, value === null ? null : "");
}
const secretOf = (id: string, field: string) =>
  (props.entries[id]![field] as string | undefined) ?? (props.edited[`${props.name}.${id}.${field}`] as null | undefined);
function remove(id: string) {
  const { [id]: _, ...rest } = props.entries;
  emit("change", rest);
}
function add() {
  const shown = Object.entries(fields.value).filter(([field]) => !isSecret(field));
  const empty = Object.fromEntries(shown.map(([field, type]) => [field, initialValue(type)]));
  emit("change", { ...props.entries, [temporaryId(props.entries)]: empty });
}
</script>

<template>
  <div class="entries">
    <fieldset v-for="(entry, id) in entries" :key="id" :data-entry="id">
      <legend>{{ titleOf(String(id)) }}</legend>
      <template v-for="(field, key) in fields" :key="key">
        <span>{{ field.label ?? key }}</span>
        <div class="control">
          <SecretInput
            v-if="isSecret(String(key))"
            :label="`${titleOf(String(id))}, ${field.label ?? key}`"
            :value="secretOf(String(id), String(key))"
            :is-stored="settings.stored.includes(`${name}.${id}.${key}`)"
            :disabled
            @change="setSecret(String(id), String(key), $event)"
          />
          <ValueControl
            v-else
            :type="field"
            :label="`${titleOf(String(id))}, ${field.label ?? key}`"
            :value="entry[key] ?? field.default"
            :disabled
            live
            @change="set(String(id), String(key), $event)"
          />
        </div>
        <small v-if="field.description" class="dim">{{ field.description }}</small>
      </template>
      <button type="button" class="remove" :aria-label="`Remove ${titleOf(String(id))}`" :disabled @click="remove(String(id))">
        Remove {{ titleOf(String(id)) }}
      </button>
    </fieldset>
    <div class="chips">
      <button
        v-for="choice in toAdd"
        :key="choice.label"
        type="button"
        :title="[choice.detail, choice.warning].filter(Boolean).join('. ')"
        :disabled
        @click="emit('change', { ...entries, ...(choice.value as Entries) })"
      >
        Add {{ choice.label }}
      </button>
      <button type="button" :disabled @click="add">Add another</button>
    </div>
  </div>
</template>

<style scoped>
.entries {
  display: grid;
  flex: 1 1 100%;
  gap: 0.7rem;
  min-width: 0;
}
fieldset {
  display: grid;
  grid-template-columns: 8rem minmax(0, 1fr);
  gap: 0.4rem 0.8rem;
  align-items: center;
  min-width: 0;
  margin: 0;
  padding: 0.5rem 0.8rem 0.8rem;
  border: 1px solid var(--line);
  border-radius: 0.5rem;
}
legend {
  padding: 0 0.3rem;
  font-weight: 600;
}
.control {
  display: flex;
  gap: 0.5rem;
  min-width: 0;
}
.control > :deep(input) {
  flex: 1 1 14rem;
  min-width: 0;
  max-width: 28rem;
}
small,
.remove {
  grid-column: 2;
}
.remove {
  justify-self: start;
}
@media (max-width: 50rem) {
  fieldset {
    grid-template-columns: minmax(0, 1fr);
  }
  small,
  .remove {
    grid-column: 1;
  }
}
</style>
