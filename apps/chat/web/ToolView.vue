<script setup lang="ts">
// Something that an agent did with a tool, so that nobody has to trust what it says about it.
import type { Use } from "./logic";

defineProps<{ text?: string | undefined; use?: Omit<Use, "title"> | undefined }>();
const STATES = { running: "…", done: "✓", failed: "✗" };
const TEXTS = { running: "Not finished", done: "Done", failed: "Failed" };
</script>

<template>
  <details class="tool" :class="use?.state">
    <summary>
      <span v-if="use" :title="TEXTS[use.state]" :aria-label="TEXTS[use.state]">{{ STATES[use.state] }}</span>
      {{ text }}
    </summary>
    <template v-if="use">
      <pre v-if="use.input">{{ use.input }}</pre>
      <pre v-if="use.output">{{ use.output }}</pre>
    </template>
  </details>
</template>

<style scoped>
.tool {
  color: var(--dim);
  font-size: 0.88rem;
}
summary {
  cursor: pointer;
  overflow-wrap: anywhere;
}
.done summary span {
  color: var(--good);
}
.failed summary span {
  color: var(--bad);
}
pre {
  max-height: 16rem;
  margin: 0.4rem 0 0;
  padding: 0.5rem 0.8rem;
  overflow: auto;
  border-left: 2px solid var(--line);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
