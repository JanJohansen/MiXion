<script setup lang="ts">
// A tool call, so that nobody has to trust what an agent says that it has done.
const { status = "running", loadAll } = defineProps<{
  title: string;
  status?: "running" | "done" | "error";
  input?: string;
  output?: string;
  /** Gets the whole of it. Only given if some of it was left out. */
  loadAll?: (() => Promise<unknown>) | undefined;
}>();
const SIGNS = { running: "…", done: "✓", error: "✗" };
const TEXTS = { running: "Not finished", done: "Done", error: "Error" };
</script>

<template>
  <details class="tool" :class="status">
    <summary>
      <span :title="TEXTS[status]" :aria-label="TEXTS[status]">{{ SIGNS[status] }}</span>
      {{ title }}
    </summary>
    <pre v-if="input">{{ input }}</pre>
    <pre v-if="output">{{ output }}</pre>
    <button v-if="loadAll" type="button" class="quiet" @click="loadAll">Show all of it</button>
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
.error summary span {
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
