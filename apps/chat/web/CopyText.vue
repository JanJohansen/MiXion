<script setup lang="ts">
// A text to paste somewhere else.
import { ref } from "vue";

const { text } = defineProps<{ label: string; text: string }>();
const isCopied = ref(false);
/** Browsers only have it for addresses that they find safe. The text can always be marked instead. */
const canCopy = Boolean(navigator.clipboard);
const problem = ref("");
async function copy() {
  try {
    await navigator.clipboard.writeText(text);
    isCopied.value = true;
  } catch {
    problem.value = "The browser did not allow it. Mark the text, and copy it.";
  }
}
</script>

<template>
  <div class="copy" role="group" :aria-label="label">
    <span>{{ label }}</span>
    <pre tabindex="0">{{ text }}</pre>
    <div v-if="canCopy" class="chips">
      <button type="button" @click="copy">{{ isCopied ? "Copied" : "Copy" }}</button>
      <small v-if="problem" class="dim">{{ problem }}</small>
    </div>
  </div>
</template>

<style scoped>
.copy {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.3rem;
}
pre {
  margin: 0;
  padding: 0.6rem 0.8rem;
  border-radius: 0.45rem;
  background: var(--back);
  font-size: 0.85rem;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: all;
}
</style>
