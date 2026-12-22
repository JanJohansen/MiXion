<script setup lang="ts">
// A message from somebody, or an answer from the model.
import { computed } from "vue";
import Icon from "@mixion/ui/Icon.vue";
import type { Item } from "@mixion/ui/session-logic";
import { toHtml } from "./markdown";
import SentPicture from "./SentPicture.vue";

const { item } = defineProps<{
  item: Extract<Item, { kind: "message" | "answer" }>;
  /** Who sent it, if it was not this browser. */
  sender?: string;
  /** Gets one of its pictures. */
  load: (name: string) => Promise<{ type: string; data: string }>;
  /** Gets the whole of it. Only given if some of it was left out. */
  loadAll?: (() => Promise<unknown>) | undefined;
  isOnline: boolean;
  /** It can be read aloud here. */
  canRead: boolean;
}>();
defineEmits<{ read: [] }>();
const html = computed(() => (item.kind === "answer" ? toHtml(item.text) : ""));
</script>

<template>
  <div class="message" :class="item.kind === 'message' ? 'user' : 'assistant'">
    <template v-if="item.kind === 'message'">
      <small v-if="sender" class="dim">{{ sender }}</small>
      <div v-if="item.pictures.length > 0" class="pictures">
        <SentPicture v-for="name in item.pictures" :key="name" :name :load :is-online />
      </div>
      <p v-if="item.text" class="text">{{ item.text }}</p>
    </template>
    <template v-else>
      <details v-if="item.thinking" class="thinking">
        <summary>{{ item.isWriting && !item.text ? "Thinking…" : "What it thought" }}</summary>
        <p>{{ item.thinking }}</p>
      </details>
      <!-- It has no HTML from the model, see markdown.ts. -->
      <div class="text answer" v-html="html" />
      <small v-if="item.isStopped" class="dim">This answer is not complete.</small>
      <button v-if="loadAll" type="button" class="quiet read" @click="loadAll">Show all of it</button>
      <button
        v-if="canRead && item.text && !item.isWriting"
        type="button"
        class="quiet read"
        title="Read this answer aloud"
        aria-label="Read this answer aloud"
        @click="$emit('read')"
      >
        <Icon name="speaker-high" />
      </button>
    </template>
  </div>
</template>
    <small v-if="message.isStopped" class="dim">This answer is not complete.</small>
    <button
      v-if="canRead && message.role === 'assistant' && message.text && !isWriting"
      type="button"
      class="quiet read"
      title="Read this answer aloud"
      aria-label="Read this answer aloud"
      @click="$emit('read')"
    >
      <Icon name="speaker-high" />
    </button>
  </div>
</template>

<style scoped>
.message {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.4rem;
}
.user {
  justify-self: end;
  max-width: 85%;
  padding: 0.55rem 0.9rem;
  border-radius: 0.9rem;
  background: var(--accent-back);
}
.user .text,
.thinking p {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.pictures {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.read {
  justify-self: start;
  padding: 0.2rem 0.4rem;
  color: var(--dim);
}
.thinking {
  color: var(--dim);
  font-size: 0.88rem;
}
.thinking summary {
  cursor: pointer;
}
.thinking p {
  margin-top: 0.3rem;
  padding-left: 0.9rem;
  border-left: 2px solid var(--line);
}
.answer {
  overflow-wrap: anywhere;
}
.answer :deep(> * + *) {
  margin-top: 0.7rem;
}
.answer :deep(:is(ul, ol)) {
  margin-bottom: 0;
  padding-left: 1.5rem;
}
.answer :deep(pre) {
  margin-bottom: 0;
  padding: 0.8rem 1rem;
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: 0.6rem;
  background: var(--panel);
}
.answer :deep(pre code) {
  overflow-wrap: normal;
}
.answer :deep(table) {
  display: block;
  overflow-x: auto;
  border-collapse: collapse;
}
.answer :deep(:is(th, td)) {
  padding: 0.3rem 0.7rem;
  border: 1px solid var(--line);
  text-align: left;
}
.answer :deep(blockquote) {
  margin-inline: 0;
  padding-left: 0.9rem;
  border-left: 3px solid var(--line);
  color: var(--dim);
}
.answer :deep(h1) {
  font-size: 1.25rem;
}
</style>
