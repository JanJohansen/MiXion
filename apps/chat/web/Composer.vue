<script setup lang="ts">
// Where a question is written.
import { nextTick, onMounted, ref } from "vue";

const { send, begun = "" } = defineProps<{
  send: (text: string) => Promise<unknown>;
  disabled?: boolean;
  /** What is in the field from the start, for somebody to write the rest. */
  begun?: string;
}>();

const text = ref(begun);
const isSending = ref(false);
const problem = ref("");
const field = ref<HTMLTextAreaElement>();

function fitHeight() {
  if (!field.value) return;
  field.value.style.height = "auto";
  field.value.style.height = `${Math.min(field.value.scrollHeight + 2, 240)}px`;
}
async function submit() {
  if (!text.value.trim() || isSending.value) return;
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
onMounted(() => {
  fitHeight();
  field.value?.focus();
  field.value?.setSelectionRange(begun.length, begun.length);
});
</script>

<template>
  <form class="composer" @submit.prevent="submit">
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <div class="row">
      <textarea
        ref="field"
        v-model="text"
        rows="1"
        aria-label="Message"
        placeholder="Write a message"
        :disabled
        @input="fitHeight"
        @keydown.enter="onEnter"
      />
      <slot />
      <button type="submit" class="main" :disabled="disabled || isSending || !text.trim()">Send</button>
    </div>
  </form>
</template>

<style scoped>
.composer {
  display: grid;
  gap: 0.4rem;
}
.row {
  display: flex;
  gap: 0.5rem;
  align-items: end;
}
textarea {
  flex: 1;
  min-width: 0;
  padding: 0.55rem 0.75rem;
  resize: none;
}
.row :is(button, :slotted(button)) {
  padding: 0.55rem 0.9rem;
}
</style>
