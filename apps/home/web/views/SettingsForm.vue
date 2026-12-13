<script setup lang="ts">
// What the program of a plugin must know. Secrets can be replaced, but are never shown.
import type { Json } from "@mixion/core";
import ValueControl from "@mixion/ui/ValueControl.vue";
import { computed, ref } from "vue";
import { changesOf, type PluginSettings } from "../logic";

const props = defineProps<{ settings: PluginSettings; isRunning: boolean; disabled: boolean }>();
const emit = defineEmits<{ save: [values: Record<string, Json>, clear: string[]] }>();

/** What has been changed here, and not saved yet. */
const edited = ref<Record<string, Json | null>>({});
const changes = computed(() => changesOf(props.settings, edited.value));
const isSecret = (name: string) => props.settings.secrets.includes(name);
const isStored = (name: string) => props.settings.stored.includes(name);
const isMissing = (name: string) => props.settings.missing.includes(name) && !changes.value.values[name];
const secretHint = (name: string) => {
  if (edited.value[name] === null) return "will be removed";
  return isStored(name) ? "filled in, and not shown" : "";
};
const textOf = (event: Event) => (event.target as HTMLInputElement).value;
function setSecret(name: string, text: string) {
  const { [name]: _, ...rest } = edited.value;
  edited.value = text === "" ? rest : { ...rest, [name]: text };
}
</script>

<template>
  <!-- A control for JSON has a form of its own. -->
  <form autocomplete="off" @submit.self.prevent="emit('save', changes.values, changes.clear)">
    <div v-for="(field, name) in settings.fields" :key="name" class="setting" :data-setting="name">
      <b>{{ field.label ?? name }}</b>
      <div class="control">
        <template v-if="isSecret(String(name))">
          <input
            type="password"
            autocomplete="new-password"
            spellcheck="false"
            :aria-label="field.label ?? String(name)"
            :placeholder="secretHint(String(name))"
            :value="edited[name] ?? ''"
            :disabled
            @input="setSecret(String(name), textOf($event))"
          />
          <button
            v-if="isStored(String(name)) && edited[name] !== null"
            type="button"
            :disabled
            @click="edited = { ...edited, [name]: null }"
          >
            Remove
          </button>
        </template>
        <ValueControl
          v-else
          :type="field"
          :label="field.label ?? String(name)"
          :value="edited[name] ?? settings.values[name]"
          :disabled
          @change="edited = { ...edited, [name]: $event }"
        />
        <span v-if="isMissing(String(name))" class="warn">needed</span>
      </div>
      <small v-if="field.description" class="dim">{{ field.description }}</small>
    </div>
    <div class="chips">
      <button type="submit" class="main" :disabled="disabled || !changes.isChanged">
        {{ isRunning ? "Save and restart" : "Save" }}
      </button>
      <button v-if="changes.isChanged" type="button" :disabled @click="edited = {}">Undo</button>
    </div>
  </form>
</template>

<style scoped>
form {
  display: grid;
  gap: 0.7rem;
  margin-top: 0.6rem;
}
.setting {
  display: grid;
  grid-template-columns: 9rem minmax(0, 1fr);
  gap: 0.2rem 0.8rem;
  align-items: center;
}
.control {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}
.control > :deep(input:not([type="color"])) {
  flex: 1 1 14rem;
  min-width: 0;
  max-width: 28rem;
}
small {
  grid-column: 2;
}
.warn {
  color: var(--warn);
}
@media (max-width: 50rem) {
  .setting {
    grid-template-columns: minmax(0, 1fr);
  }
  small {
    grid-column: 1;
  }
}
</style>
