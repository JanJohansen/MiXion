<script setup lang="ts">
// The text of instructions or a skill. It is a file, which others can change while it is open here.
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import { computed, ref, watch } from "vue";
import { addressOf } from "./logic";
import { useChat } from "./store";

const { id } = defineProps<{ id: string }>();
const { objects, skills } = useChat();
const item = computed(() => objects.value.get(id));
const file = computed(() => item.value?.object as RemoteObject<DefinitionOf<"Skill@1">> | undefined);
const isSkill = computed(() => skills.value.some((skill) => skill.id === id));
const { value: text } = useValue(() => file.value?.outs.text);
const { value: version } = useValue(() => file.value?.outs.version);
const { value: path } = useValue(() => file.value?.outs.file);
const { value: canEdit } = useValue(() => file.value?.outs.canEdit);

/** What is written here, and the version that it began with. Null if it is as in the file. */
const draft = ref<{ text: string; version: string } | null>(null);
const isBehind = computed(() => draft.value !== null && draft.value.version !== version.value);
const problem = ref("");
const isSaving = ref(false);
// What was written here has been saved, or somebody else has written the same.
watch(text, (now) => {
  if (draft.value?.text === now) draft.value = null;
});

function write(event: Event) {
  const { value } = event.target as HTMLTextAreaElement;
  draft.value = { text: value, version: draft.value?.version ?? version.value ?? "" };
}
async function attempt(action: () => Promise<unknown>) {
  isSaving.value = true;
  problem.value = "";
  try {
    await action();
  } catch (error) {
    problem.value = (error as Error).message;
  } finally {
    isSaving.value = false;
  }
}
const save = () =>
  attempt(async () => {
    await file.value!.calls.save({ ...draft.value! });
    draft.value = null;
  });
function remove() {
  if (!confirm("Remove it? Its file is moved to the trash, which is a folder in MiXion's data.")) return;
  void attempt(async () => {
    await file.value!.calls.remove();
    location.hash = addressOf("files");
  });
}
</script>

<template>
  <p v-if="!item" class="page dim">It is not there.</p>
  <form v-else class="page" @submit.prevent="save">
    <h1>{{ item.descriptor.name }}</h1>
    <p v-if="isSkill" class="dim">
      It begins with a description that tells agents when to use it. Other files in its folder can be mentioned here.
    </p>
    <textarea
      :value="draft?.text ?? text ?? ''"
      rows="22"
      :aria-label="isSkill ? 'Skill' : 'Instructions'"
      :readonly="!canEdit"
      spellcheck="false"
      @input="write"
    />
    <small class="dim path">{{ path }}</small>
    <p v-if="!canEdit" class="dim">It can only be read here, since it is in a folder that MiXion may not change.</p>
    <p v-if="isBehind" class="warn">
      The file has been changed since you began.
      <button type="button" @click="draft = null">Show what it has now</button>
    </p>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <div v-if="canEdit" class="chips">
      <button type="submit" class="main" :disabled="!draft || isBehind || isSaving">Save</button>
      <button type="button" :disabled="!draft || isSaving" @click="draft = null">Undo</button>
      <button type="button" :disabled="isSaving" @click="remove">Remove</button>
    </div>
  </form>
</template>

<style scoped>
.page {
  display: grid;
  gap: 1rem;
  max-width: 52rem;
  padding: 1.5rem 2rem 4rem;
}
.path {
  overflow-wrap: anywhere;
}
.warn {
  color: var(--warn);
}
</style>
