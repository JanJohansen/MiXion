<script setup lang="ts">
// What the voice is doing, above the field for messages.
import { useVoice } from "./voice";

const { line, problem } = useVoice();
</script>

<template>
  <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  <p v-else-if="line?.state.ear === 'working'" class="dim" role="status">Writing what you said…</p>
</template>
