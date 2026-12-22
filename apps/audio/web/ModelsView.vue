<script setup lang="ts">
// The models that turn speech into text and text into speech, and those that remove noise.
import ModelPanel from "./ModelPanel.vue";
import { useAudio } from "./store";

const { writers, speakers, noiseSuppressors } = useAudio();
</script>

<template>
  <article class="page">
    <h1>Models</h1>
    <p class="dim">
      The one with the highest priority that works is used. If it is not ready, another one works while it starts. Each
      model is an object, so a flow can change all of this too.
    </p>
    <h2>Text to speech</h2>
    <ModelPanel v-for="{ id, object, descriptor } in speakers" :key="id" :object :descriptor />
    <p v-if="speakers.length === 0">There is none. Approve "Speech on the processor" in Administration.</p>
    <h2>Speech to text</h2>
    <ModelPanel v-for="{ id, object, descriptor } in writers" :key="id" :object :descriptor />
    <p v-if="writers.length === 0">There is none. Approve "Speech on the processor" in Administration.</p>
    <h2>Removing noise from samples of voices</h2>
    <ModelPanel v-for="{ id, object, descriptor } in noiseSuppressors" :key="id" :object :descriptor />
    <p v-if="noiseSuppressors.length === 0">
      Only the simple one that every page has. For a better one, approve "Speech on the processor" in Administration.
    </p>
  </article>
</template>
