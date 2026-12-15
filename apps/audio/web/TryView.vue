<script setup lang="ts">
// Says what it hears, and tells how long that takes. It needs no flow.
import { useHub } from "@mixion/sdk/vue";
import TalkButton from "@mixion/ui/TalkButton.vue";
import { VoiceLine } from "@mixion/ui/voice-line";
import { onScopeDispose, ref, shallowRef } from "vue";
import { useAudio } from "./store";

const hub = useHub();
const { voices } = useAudio();
const line = shallowRef<VoiceLine | null>(null);
const heard = ref("");
const text = ref("It is twelve degrees outside, and it will probably rain in the afternoon.");
const problem = ref("");
const voice = ref("");
let isGone = false;

VoiceLine.open(hub, "Try it", (words) => {
  heard.value = words;
  say(words);
}).then(
  (opened) => {
    if (isGone) void opened.close();
    else line.value = opened;
  },
  (error: Error) => (problem.value = `The Audio app is not ready: ${error.message}`),
);
onScopeDispose(() => {
  isGone = true;
  void line.value?.close();
});

function say(words: string) {
  problem.value = "";
  line.value!.say(words).catch((error: Error) => (problem.value = error.message));
}
function readText() {
  line.value!.hush();
  void line.value!.station.allowSound();
  say(text.value);
}
const chooseVoice = () => line.value?.mouth.ins.voice.set(voice.value || null);
</script>

<template>
  <article class="page">
    <h1>Try it</h1>
    <p class="dim">Say something, and it is written and then read aloud. Nothing is kept.</p>
    <p v-if="problem || line?.state.problem || line?.station.state.problem" class="problem" role="alert">
      {{ problem || line?.station.state.problem || line?.state.problem }}
    </p>
    <template v-if="line">
      <section class="panel">
        <div class="row">
          <TalkButton :state="line.station.state" @press="line.press()" @release="line.release()" />
          <span role="status" class="dim">
            {{ line.state.ear === "working" ? "Writing…" : line.state.mouth === "working" ? "Making the voice…" : "" }}
          </span>
        </div>
        <p v-if="heard" class="heard">{{ heard }}</p>
        <p v-if="line.state.heardAfter" class="dim">
          {{ line.state.heardBy }} wrote it {{ line.state.heardAfter.toFixed(2) }} s after you stopped.
        </p>
      </section>
      <form class="panel" @submit.prevent="readText">
        <label>
          Text
          <textarea v-model="text" rows="3" />
        </label>
        <div class="row">
          <label class="row">
            Voice
            <select v-model="voice" @change="chooseVoice">
              <option value="">The usual one</option>
              <option v-for="{ id, descriptor } in voices" :key="id" :value="id">{{ descriptor.name }}</option>
            </select>
          </label>
          <button type="submit" class="main" :disabled="!text.trim()">Read aloud</button>
          <button type="button" :disabled="line.state.mouth === 'idle'" @click="line.hush()">Stop</button>
        </div>
        <p v-if="line.state.spokeAfter" class="dim">
          {{ line.state.spokenBy }} began to speak after {{ line.state.spokeAfter.toFixed(2) }} s.
        </p>
      </form>
    </template>
  </article>
</template>

<style scoped>
.heard {
  font-size: 1.15rem;
}
</style>
