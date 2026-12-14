<script setup lang="ts">
// What the program of a plugin must know. Secrets can be replaced, but are never shown.
import { isEqual, type Json } from "@mixion/core";
import ValueControl from "@mixion/ui/ValueControl.vue";
import { computed, ref } from "vue";
import { changesOf, choicesFor, type Entries, isEntries, type PluginSettings } from "../logic";
import EntriesControl from "./EntriesControl.vue";
import SecretInput from "./SecretInput.vue";

const props = defineProps<{ settings: PluginSettings; isRunning: boolean; disabled: boolean }>();
const emit = defineEmits<{ save: [values: Record<string, Json>, clear: string[]]; detect: [] }>();

/** What has been changed here, and not saved yet. */
const edited = ref<Record<string, Json | null>>({});
const changes = computed(() => changesOf(props.settings, edited.value));
const isSecret = (name: string) => props.settings.secrets.includes(name);
const isStored = (name: string) => props.settings.stored.includes(name);
const valueOf = (name: string) => edited.value[name] ?? props.settings.values[name];
const choices = (name: string) => choicesFor(props.settings, name, valueOf(name));
/** Where the value is among the choices. -1 if it was typed. */
const chosen = (name: string) => choices(name).findIndex(({ value }) => isEqual(value, valueOf(name)));
const hasLooked = computed(() => Object.keys(props.settings.choices).length > 0);
const foundNothing = (name: string) => props.settings.choices[name]?.length === 0 && isMissing(name);
function choose(name: string, event: Event) {
  const choice = choices(name)[Number((event.target as HTMLSelectElement).value)];
  if (choice) edited.value = { ...edited.value, [name]: choice.value };
}
const isMissing = (name: string) => props.settings.missing.includes(name) && !changes.value.values[name];
/** Null removes what is stored, and an empty text lets it be. */
function setSecret(name: string, text: string | null) {
  const { [name]: _, ...rest } = edited.value;
  edited.value = text === "" ? rest : { ...rest, [name]: text };
}
</script>

<template>
  <!-- A control for JSON has a form of its own. -->
  <form autocomplete="off" @submit.self.prevent="emit('save', changes.values, changes.clear)">
    <div v-for="(field, name) in settings.fields" :key="name" class="setting" :class="{ long: isEntries(field) }" :data-setting="name">
      <b>{{ field.label ?? name }}</b>
      <div class="control">
        <SecretInput
          v-if="isSecret(String(name))"
          :label="field.label ?? String(name)"
          :value="edited[name] as string | null | undefined"
          :is-stored="isStored(String(name))"
          :disabled
          @change="setSecret(String(name), $event)"
        />
        <EntriesControl
          v-else-if="isEntries(field)"
          :name="String(name)"
          :type="field"
          :entries="(valueOf(String(name)) ?? {}) as Entries"
          :edited
          :settings
          :disabled
          @change="edited = { ...edited, [name]: $event }"
          @secret="setSecret"
        />
        <template v-else>
          <select
            v-if="choices(String(name)).length > 0"
            class="choices"
            :aria-label="`${field.label ?? name}, found on this machine`"
            :value="chosen(String(name))"
            :disabled
            @change="choose(String(name), $event)"
          >
            <option :value="-1" disabled>Choose what was found, or type below</option>
            <option v-for="(choice, index) in choices(String(name))" :key="index" :value="index">
              {{ [choice.warning ? `${choice.label} (may not work)` : choice.label, choice.detail].filter(Boolean).join(" · ") }}
            </option>
          </select>
          <ValueControl
            :type="field"
            :label="field.label ?? String(name)"
            :value="valueOf(String(name))"
            :disabled
            live
            @change="edited = { ...edited, [name]: $event }"
          />
        </template>
        <span v-if="isMissing(String(name))" class="warn">needed</span>
      </div>
      <small v-if="!isEntries(field) && choices(String(name))[chosen(String(name))]?.warning" class="warn">
        {{ choices(String(name))[chosen(String(name))]!.warning }}
      </small>
      <small v-if="foundNothing(String(name))" class="warn">Nothing was found, so it must be typed.</small>
      <small v-if="field.description" class="dim">{{ field.description }}</small>
    </div>
    <p v-if="settings.problem" class="problem">It could not look for values: {{ settings.problem }}</p>
    <div class="chips">
      <button type="submit" class="main" :disabled="disabled || !changes.isChanged">
        {{ isRunning ? "Save and restart" : "Save" }}
      </button>
      <button v-if="changes.isChanged" type="button" :disabled @click="edited = {}">Undo</button>
      <button
        v-if="settings.canDetect"
        type="button"
        :disabled="disabled || settings.isDetecting"
        title="Looks on the machine that MiXion runs on, and fills in what is empty"
        @click="emit('detect')"
      >
        {{ settings.isDetecting ? "Looking…" : hasLooked ? "Look again" : "Look for values" }}
      </button>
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
.setting.long {
  grid-template-columns: minmax(0, 1fr);
}
.setting.long > small {
  grid-row: 2;
  grid-column: 1;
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
.choices {
  flex: 1 1 100%;
  min-width: 0;
  max-width: 36rem;
  text-overflow: ellipsis;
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
