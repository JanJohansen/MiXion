<script setup lang="ts">
// What was said and answered, beside a button to talk with an agent.
import type { Talk } from "./talk";
import { answersTo } from "./talk-logic";

const { talk, hasActions = true } = defineProps<{
  talk: Talk;
  /** The buttons below the answer. A page that has them somewhere else leaves them out. */
  hasActions?: boolean;
}>();
const { heard, answer, asked, session, isSpeaking, canRenew, status, problem, handOver, hush, renew, reply } = talk;
</script>

<template>
  <p v-if="heard" class="dim heard">{{ heard }}</p>
  <p v-if="answer" class="answer">{{ answer }}</p>
  <p v-if="status" class="dim" role="status">{{ status }}</p>
  <div v-for="request in asked" :key="request.id" class="asked" role="group" :aria-label="request.title">
    <b>{{ request.title }}</b>
    <p v-if="request.text" class="text">{{ request.text }}</p>
    <div class="chips">
      <button v-for="option in answersTo(request)" :key="option" type="button" @click="reply(request.id, option)">{{ option }}</button>
      <a v-if="answersTo(request).length === 0" :href="`/apps/chat/#/session/${encodeURI(session)}`" @click="handOver">Answer in Chat</a>
    </div>
  </div>
  <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  <p v-if="hasActions && (session || isSpeaking)" class="after">
    <button v-if="isSpeaking" type="button" title="Stop reading aloud. The rest of the answer is still written" @click="hush">Be silent</button>
    <a v-if="session" :href="`/apps/chat/#/session/${encodeURI(session)}`" @click="handOver">Open in Chat</a>
    <button v-if="session" type="button" :disabled="!canRenew" title="What you say next begins a new conversation. This one is still in Chat" @click="renew">New conversation</button>
  </p>
</template>

<style scoped>
.heard::before {
  content: "“";
}
.heard::after {
  content: "”";
}
.answer,
.text {
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.answer {
  font-size: 1.1rem;
}
.text {
  max-height: 8rem;
  overflow: auto;
  font-size: 0.88rem;
}
.asked {
  display: grid;
  gap: 0.4rem;
  padding-left: 0.7rem;
  border-left: 3px solid var(--warn);
}
.after {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  align-items: center;
  font-size: 0.9rem;
}
</style>
