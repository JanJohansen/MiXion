<script setup lang="ts">
// Where a message is written, with its pictures. The slot `tools` is for how the agent answers, and the
// other one for buttons beside Send.
import Icon from "@mixion/ui/Icon.vue";
import { nextTick, onMounted, ref } from "vue";
import { type Draft, picturesIn } from "./pictures";

const { send, begun = "", drafts = [], canSee = false, addPictures } = defineProps<{
  send: (text: string) => Promise<unknown>;
  disabled?: boolean;
  /** What is in the field from the start, for somebody to write the rest. */
  begun?: string;
  drafts?: readonly Draft[];
  /** The model can see pictures. */
  canSee?: boolean;
  addPictures?: (files: readonly File[]) => Promise<void>;
}>();
defineEmits<{ remove: [draft: Draft] }>();

const text = ref(begun);
const isSending = ref(false);
const isOver = ref(false);
const problem = ref("");
const field = ref<HTMLTextAreaElement>();
const chooser = ref<HTMLInputElement>();

function fitHeight() {
  if (!field.value) return;
  field.value.style.height = "auto";
  field.value.style.height = `${Math.min(field.value.scrollHeight + 2, 240)}px`;
}
async function submit() {
  if ((!text.value.trim() && drafts.length === 0) || isSending.value) return;
  isSending.value = true;
  problem.value = "";
  const sent = text.value;
  try {
    await send(sent);
    if (text.value === sent) text.value = "";
  } catch (error) {
    problem.value = (error as Error).message; // What was written is still there.
  } finally {
    isSending.value = false;
    await nextTick();
    fitHeight();
    field.value?.focus();
  }
}
/** Enter sends, but not while a letter is being composed, as in Japanese. */
function onEnter(event: KeyboardEvent) {
  if (event.shiftKey || event.isComposing) return;
  event.preventDefault();
  void submit();
}
async function add(files: readonly File[]) {
  problem.value = "";
  try {
    if (!canSee) throw new Error("The model of this agent cannot see pictures");
    await addPictures?.(files);
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
/** Pasted or dropped. A text goes on into the field. */
function take(event: Event, data: DataTransfer | null) {
  const files = picturesIn(data);
  isOver.value = false;
  // What is copied from a document is often both, and then the text is meant.
  if (files.length === 0 || (event.type === "paste" && data?.getData("text/plain"))) return;
  event.preventDefault();
  void add(files);
}
function onChosen(event: Event) {
  const input = event.target as HTMLInputElement;
  void add([...(input.files ?? [])]);
  input.value = ""; // So that the same one can be chosen again.
}
onMounted(() => {
  fitHeight();
  field.value?.focus();
  field.value?.setSelectionRange(begun.length, begun.length);
});
</script>

<template>
  <form
    class="composer"
    :class="{ over: isOver && canSee }"
    @submit.prevent="submit"
    @dragover.prevent="isOver = true"
    @dragleave="isOver = false"
    @drop="take($event, $event.dataTransfer)"
  >
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <ul v-if="drafts.length > 0" aria-label="Pictures to send">
      <li v-for="draft in drafts" :key="draft.id">
        <img :src="draft.url" alt="A picture to send" />
        <button type="button" aria-label="Remove the picture" title="Remove the picture" @click="$emit('remove', draft)">
          <Icon name="x" />
        </button>
      </li>
    </ul>
    <textarea
      ref="field"
      v-model="text"
      rows="1"
      aria-label="Message"
      placeholder="Write a message"
      :disabled
      @input="fitHeight"
      @keydown.enter="onEnter"
      @paste="take($event, $event.clipboardData)"
    />
    <div class="row">
      <template v-if="canSee">
        <button type="button" title="Add pictures. They can also be pasted or dropped here" aria-label="Add pictures" :disabled @click="chooser?.click()">
          <Icon name="image" />
        </button>
        <input ref="chooser" type="file" accept="image/*" multiple hidden aria-label="Pictures" @change="onChosen" />
      </template>
      <slot name="tools" />
      <div class="end">
        <slot />
        <button type="submit" class="main" :disabled="disabled || isSending || (!text.trim() && drafts.length === 0)">Send</button>
      </div>
    </div>
  </form>
</template>

<style scoped>
.composer {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.5rem;
  border-radius: 0.6rem;
}
.over {
  outline: 2px dashed var(--accent);
  outline-offset: 0.3rem;
}
.row,
.end {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}
/* On a phone, they get a row of their own. */
.end {
  justify-content: flex-end;
  margin-left: auto;
}
textarea {
  width: 100%;
  padding: 0.55rem 0.75rem;
  resize: none;
}
.row :is(button, :slotted(button)) {
  padding: 0.55rem 0.9rem;
}
ul {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  position: relative;
  line-height: 0;
}
li img {
  width: 5rem;
  height: 5rem;
  border: 1px solid var(--line);
  border-radius: 0.6rem;
  object-fit: cover;
}
li button {
  position: absolute;
  top: 0.2rem;
  right: 0.2rem;
  padding: 0.25rem;
  border-radius: 50%;
  background: var(--panel);
}
</style>
