<script setup lang="ts">
// The microphone and the speaker of this browser: whether MiXion may use them, and for what.
import { browserName } from "@mixion/ui/connect";
import { hasAudio, stationName, audioVolume, talksWith } from "@mixion/ui/frame";
import { computed, ref } from "vue";
import { nameOfStation } from "../audio";
import { useStore } from "../store";

const { lists, partner, partners, audio } = useStore();
const { station, problem } = audio;
const canTalk = computed(() => [...lists.offers.value.values()].some(({ type }) => type === "SpeechToText@1"));

const refusal = ref("");
async function turn(event: Event) {
  hasAudio.value = (event.target as HTMLInputElement).checked;
  refusal.value = "";
  if (!hasAudio.value) return;
  // It stays the same one when another agent is made later.
  if (talksWith.value === null && partner.value) talksWith.value = partner.value;
  await audio.ask().catch((error: Error) => (refusal.value = error.message));
}

const others = (mine: "from" | "to", other: "from" | "to", port: string) =>
  computed(() =>
    [...lists.links.value.values()]
      .filter((link) => link[mine] === `${station.value?.object.id}#${port}`)
      .map((link) => lists.objects.value.get(link[other].split("#")[0]!)?.descriptor.name ?? link[other]),
  );
const listeners = others("from", "to", "outs.audio");
const sources = others("to", "from", "ins.audio");

/** Three quiet tones, so that somebody can hear that the speaker works. */
async function playTones() {
  await station.value!.allowAudio();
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
  <section class="panel audio" aria-label="Microphone and speaker">
    <label class="row"><input type="checkbox" :checked="hasAudio" @change="turn" /> Use the microphone and the speaker of this browser</label>
    <p class="dim">
      A button to talk is then on every page, and flows can use both while MiXion is open here. The microphone is only on
      while somebody holds a button, and half a minute after that.
    </p>
    <template v-if="hasAudio">
      <p v-if="refusal || problem" class="problem" role="alert">{{ refusal || problem }}</p>
      <label class="field">
        Name
        <input
          type="text"
          :value="stationName"
          :placeholder="`${browserName()}, or such as Tablet in the kitchen`"
          maxlength="60"
          @change="stationName = ($event.target as HTMLInputElement).value.trim()"
        />
      </label>
      <label class="field">
        The button talks with
        <select :value="partner" @change="talksWith = ($event.target as HTMLSelectElement).value">
          <option v-for="{ id, name } in partners" :key="id" :value="id">{{ name }}</option>
          <option value="">The flows that listen to this browser</option>
        </select>
      </label>
      <p v-if="partner && !canTalk" class="warn">
        This browser may not talk with agents yet. An administrator can allow it under Clients, with the profile User.
      </p>
      <div class="field">
        <label class="field">
          Volume
          <input v-model.number="audioVolume" type="range" min="0" max="100" />
        </label>
        <span class="dim">{{ audioVolume }} %</span>
        <button type="button" :disabled="!station" @click="playTones">Test the speaker</button>
        <span v-if="station?.state.isPlaying" role="status" class="dim">Playing.</span>
      </div>
      <p v-if="station" class="dim">
        Flows know it as “{{ nameOfStation }}”. The microphone is linked to {{ listeners.join(", ") || "nothing" }}, and the
        speaker to {{ sources.join(", ") || "nothing" }}.
      </p>
    </template>
    <p class="dim">Voices, and the audio models, are in <a href="#/audio">Audio</a>.</p>
  </section>
</template>

<style scoped>
.audio {
  display: grid;
  gap: 0.7rem;
  padding: 0.9rem 1.1rem;
}
.row {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}
.field {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem 1rem;
  align-items: center;
}
input[type="text"] {
  flex: 1;
  max-width: 24rem;
}
.warn {
  color: var(--warn);
}
</style>
