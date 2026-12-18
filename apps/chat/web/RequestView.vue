<script setup lang="ts">
// Something that a conversation asks a person, such as whether it may run a command.
import { ref } from "vue";
import CodeRequest from "./CodeRequest.vue";
import type { Request } from "./logic";

const { request, reply } = defineProps<{ request: Request; reply: (answer: string) => Promise<unknown> }>();
const text = ref(request.suggestion ?? "");
const isSending = ref(false);
const problem = ref("");

async function send(answer: string) {
  isSending.value = true;
  problem.value = "";
  try {
    await reply(answer);
  } catch (error) {
    problem.value = (error as Error).message;
    isSending.value = false;
  }
}
</script>

<template>
  <form class="request panel" :aria-label="request.title" @submit.prevent="send(text)">
    <b>{{ request.title }}</b>
    <template v-if="Object.keys(request.code ?? {}).length > 0">
      <p v-if="request.text">{{ request.text }}</p>
      <CodeRequest :request :is-sending @answer="send" />
    </template>
    <pre v-else-if="request.text" tabindex="0">{{ request.text }}</pre>
    <!-- No button has the focus, so that nobody says yes while they write something else. -->
    <div v-if="request.options?.length" class="chips">
      <button v-for="option in request.options" :key="option" type="button" :disabled="isSending" @click="send(option)">
        {{ option }}
      </button>
    </div>
    <template v-else-if="Object.keys(request.code ?? {}).length === 0">
      <textarea v-model="text" rows="2" :aria-label="request.title" />
      <div class="chips">
        <button type="submit" class="main" :disabled="isSending || !text.trim()">Answer</button>
        <button type="button" :disabled="isSending" @click="send('')">No answer</button>
      </div>
    </template>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  </form>
</template>

<style scoped>
.request {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.6rem;
  padding: 0.8rem 1rem;
  border-color: var(--warn);
}
.request :deep(pre) {
  max-height: 18rem;
  margin: 0;
  padding: 0.6rem 0.8rem;
  overflow: auto;
  border-radius: 0.45rem;
  background: var(--back);
  font-size: 0.88rem;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
