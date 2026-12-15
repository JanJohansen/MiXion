<script setup lang="ts">
// The microphone and the speaker of this browser, which flows can use.
import { useLists } from "@mixion/ui/lists";
import TalkButton from "@mixion/ui/TalkButton.vue";
import { computed, ref, watch } from "vue";
import { renameStation, station, stationName, stationProblem, useAudio } from "./store";

const { objects, links } = useAudio();
const { urlOf } = useLists();
const id = computed(() => station.value?.object.id ?? "");
const state = computed(() => station.value?.state ?? null);

const others = (mine: "from" | "to", other: "from" | "to", port: string) =>
  computed(() =>
    [...links.value.values()]
      .filter((link) => link[mine] === `${id.value}#${port}`)
      .map((link) => {
        const object = link[other].split("#")[0]!;
        return { object, name: objects.value.get(object)?.descriptor.name ?? object };
      }),
  );
const listeners = others("from", "to", "outs.audio");
const sources = others("to", "from", "ins.audio");

const volume = ref(100);
watch(station, (station) => (volume.value = station?.object.ins.volume.value ?? 100), { immediate: true });
const setVolume = (event: Event) => {
  volume.value = Number((event.target as HTMLInputElement).value);
  void station.value?.object.ins.volume.set(volume.value);
};

/** Three quiet tones, so that somebody can hear that the speaker works. */
async function playTones() {
  await station.value!.allowSound();
  const sampleRate = 24_000;
  const samples = Int16Array.from({ length: sampleRate * 0.9 }, (_, at) => {
    const seconds = at / sampleRate;
    const pitch = [440, 554, 659][Math.min(2, Math.floor(seconds / 0.3))]!;
    return Math.sin(2 * Math.PI * pitch * seconds) * Math.sin((Math.PI * (seconds % 0.3)) / 0.3) * 5000;
  });
  station.value!.play({ sampleRate, channels: 1, samples });
}
</script>

<template>
  <article class="page">
    <h1>Microphone and speaker</h1>
    <p class="dim">
      While this page is open, this browser is an object that flows can use. Sound is sent only while you hold the
      button, and pressing it stops what is being said.
    </p>
    <p v-if="stationProblem" class="problem" role="alert">{{ stationProblem }}</p>
    <template v-if="station && state">
      <div class="button">
        <TalkButton is-large :state @press="station.press()" @release="station.release()" />
        <p role="status" class="dim">
          <template v-if="state.isTalking">Release the button when you have finished.</template>
          <template v-else-if="state.isPlaying">Playing.</template>
          <template v-else-if="state.isWanted">Somebody listens when you hold the button.</template>
          <template v-else>Nobody listens yet. Link this object to "Speech to text" in a flow.</template>
        </p>
        <p v-if="state.problem" class="problem" role="alert">{{ state.problem }}</p>
      </div>
      <section class="panel">
        <label>
          Name
          <input
            type="text"
            :value="stationName"
            maxlength="60"
            @change="renameStation(($event.target as HTMLInputElement).value.trim() || stationName)"
          />
        </label>
        <div class="row">
          <label class="row">
            Volume
            <input type="range" min="0" max="100" :value="volume" @input="setVolume" />
            <span class="dim">{{ volume }} %</span>
          </label>
          <button type="button" @click="playTones">Play a sound</button>
        </div>
      </section>
      <section class="panel">
        <p>
          The microphone is linked to
          <template v-for="({ object, name }, index) in listeners" :key="object">
            <template v-if="index > 0">, </template><a :href="urlOf?.(object)">{{ name }}</a>
          </template>
          <template v-if="listeners.length === 0">nothing</template>.
        </p>
        <p>
          The speaker is linked to
          <a v-for="{ object, name } in sources" :key="object" :href="urlOf?.(object)">{{ name }}</a>
          <template v-if="sources.length === 0">nothing</template>.
        </p>
        <p class="dim">
          It is <a :href="urlOf?.(id)"><code>{{ id }}</code></a> in the Explorer.
        </p>
      </section>
    </template>
  </article>
</template>

<style scoped>
.button {
  display: grid;
  gap: 1rem;
  justify-items: center;
  padding: 2.5rem 0 1rem;
  text-align: center;
}
</style>
