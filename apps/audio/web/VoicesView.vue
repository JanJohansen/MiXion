<script setup lang="ts">
// All voices, and which one is the usual.
import { useValue } from "@mixion/sdk/vue";
import { computed, ref } from "vue";
import { addressOf, useAudio } from "./store";

const { voices, maker } = useAudio();
const { value: usual } = useValue(() => maker.value?.ins.voice);
const known = computed(() => (voices.value.some(({ id }) => id === usual.value) ? usual.value! : ""));
const { value: divide } = useValue(() => maker.value?.ins.divide);
const WAYS = [
  ["sentences", "Each sentence by itself"],
  ["first", "The first sentence, then the rest together"],
  ["all", "Everything at once, when it has been written"],
] as const;
type Way = (typeof WAYS)[number][0];
const problem = ref("");
async function attempt(action: () => Promise<unknown>) {
  problem.value = "";
  try {
    await action();
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
const choose = (id: string) => attempt(() => maker.value!.ins.voice.set(id || null));
const chooseWay = (event: Event) => attempt(() => maker.value!.ins.divide.set((event.target as HTMLSelectElement).value as Way));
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
    <section class="panel">
      <h2>What is said in one go</h2>
      <label class="row">
        Usually
        <select :value="divide ?? 'sentences'" :disabled="!maker" @change="chooseWay">
          <option v-for="[way, label] in WAYS" :key="way" :value="way">{{ label }}</option>
        </select>
      </label>
      <p class="dim">
        Sentence by sentence, speech begins early, but a sound that a model puts before its first word comes in each of
        them. Together, they sound more like one text. With everything at once, nothing is heard until all of it has
        been written. Each "Text to speech" in a flow can have its own choice.
      </p>
    </section>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <p v-if="!maker" class="warn">The program of the Audio app is not running.</p>
    <p><a :href="addressOf('new-voice')">New voice</a></p>
  </article>
</template>
