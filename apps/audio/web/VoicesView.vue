<script setup lang="ts">
// All voices, and which one is the usual.
import { useValue } from "@mixion/sdk/vue";
import { computed, ref } from "vue";
import { addressOf, useAudio } from "./store";

const { voices, maker } = useAudio();
const { value: usual } = useValue(() => maker.value?.ins.voice);
const known = computed(() => (voices.value.some(({ id }) => id === usual.value) ? usual.value! : ""));
const problem = ref("");
async function choose(id: string) {
  problem.value = "";
  try {
    await maker.value!.ins.voice.set(id || null);
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
</script>

<template>
  <article class="page">
    <h1>Voices</h1>
    <p class="dim">
      A voice is made from a few seconds of somebody who speaks, and works with every model. Each "Text to speech" in a
      flow can have its own. The usual voice is used everywhere else, such as in Chat.
    </p>
    <section class="panel">
      <h2>The usual voice</h2>
      <label class="row">
        <input type="radio" name="usual" :checked="!known" :disabled="!maker" @change="choose('')" />
        Each model's own voice
      </label>
      <div v-for="{ id, descriptor } in voices" :key="id" class="row">
        <label class="row">
          <input type="radio" name="usual" :checked="known === id" :disabled="!maker" @change="choose(id)" />
          {{ descriptor.name }}
        </label>
        <a :href="addressOf('voice', id)">Change</a>
      </div>
    </section>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <p v-if="!maker" class="warn">The program of the Audio app is not running.</p>
    <p><a :href="addressOf('new-voice')">New voice</a></p>
  </article>
</template>
