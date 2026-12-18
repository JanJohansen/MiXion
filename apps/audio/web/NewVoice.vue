<script setup lang="ts">
// Makes a voice: somebody speaks or a file is chosen, then the text is written and checked.
import type { Sound } from "@mixion/core";
import { useHub } from "@mixion/sdk/vue";
import { secondsOf, writeWav } from "@mixion/speech/wav";
import { transcribe } from "@mixion/ui/voice-line";
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import { adviceOn, type Better, clean, cleanBetter, cut, LONGEST, type Recording, readFile, record, type Sample, SHORTEST, toBase64, trim } from "./recording";
import { addressOf, station, useAudio } from "./store";

const hub = useHub();
const { maker } = useAudio();

/** Longer ones must be cut first, or writing the text takes too long. */
const LONGEST_TO_WRITE = 60;
const name = ref("");
const text = ref("");
const sample = shallowRef<Sample | null>(null);
/** In percent, as the sliders show it. */
const strength = ref(100);
const pauses = ref(0);
/** What a model made of it, which is used unless somebody chooses RNNoise. */
const better = shallowRef<Better | null>(null);
const isSimple = ref(false);
/** Why there is no model for it. */
const whyNot = ref("");
const sound = shallowRef<Sound | null>(null);
/** The newest wish wins, if somebody moves a slider while it works. */
let cleaning = 0;
async function cleanAgain(): Promise<void> {
  if (!sample.value) return;
  const mine = ++cleaning;
  const made = await clean(sample.value, isSimple.value ? null : better.value, { strength: strength.value / 100, pauses: pauses.value / 100 });
  if (mine === cleaning) sound.value = made;
}
watch([strength, pauses, isSimple], () => void cleanAgain().catch((error) => (problem.value = error.message)));
const from = ref(0);
const to = ref(0);
const isAllowed = ref(false);
const problem = ref("");
const doing = ref<"" | "opening" | "recording" | "writing" | "saving">("");
const recorded = ref(0);
let recording: Recording | null = null;

const total = computed(() => (sound.value ? secondsOf(sound.value) : 0));
const part = computed(() => (sound.value ? cut(sound.value, from.value, to.value) : null));
const seconds = computed(() => Math.max(0, to.value - from.value));
const advice = computed(() => (sound.value ? adviceOn(text.value, seconds.value) : ""));
const isBusy = computed(() => doing.value !== "");
const canSave = computed(
  () =>
    !!name.value.trim() &&
    isAllowed.value &&
    seconds.value >= SHORTEST &&
    seconds.value <= LONGEST,
);

async function attempt(what: "opening" | "writing" | "saving", action: () => Promise<unknown>) {
  doing.value = what;
  problem.value = "";
  try {
    await action();
  } catch (error) {
    problem.value = (error as Error).message;
  } finally {
    if (doing.value === what) doing.value = "";
  }
}

const start = () =>
  attempt("opening", async () => {
    recorded.value = 0;
    recording = await record(
      (seconds) => (recorded.value = seconds),
      () => void finish(),
    );
    doing.value = "recording";
  });
async function finish() {
  const ended = recording;
  recording = null;
  if (ended) await attempt("writing", async () => use(await ended.stop()));
}
const choose = (event: Event) => {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (file) void attempt("writing", async () => use(await readFile(file)));
};
async function use(made: Sample) {
  better.value = null;
  whyNot.value = "";
  try {
    if (!maker.value) throw new Error("The program of the Audio app is not running");
    const { calls } = maker.value;
    better.value = await cleanBetter(made, (wav) => calls.clean({ wav }));
  } catch (error) {
    whyNot.value = (error as Error).message;
  }
  sample.value = made;
  await cleanAgain();
  ({ from: from.value, to: to.value } = trim(sound.value!));
  text.value = "";
  if (seconds.value <= LONGEST_TO_WRITE) await write();
}
async function write() {
  text.value = await transcribe(hub, part.value!);
}

async function listen() {
  await station.value!.allowSound();
  station.value!.silence();
  station.value!.play(part.value!);
}
const save = () =>
  attempt("saving", async () => {
    const { object } = await maker.value!.calls.create({
      name: name.value,
      text: text.value,
      wav: toBase64(writeWav(part.value!)),
    });
    location.hash = addressOf("voice", object);
  });
onScopeDispose(() => void recording?.stop().catch(() => {}));
</script>

<template>
  <form class="page" @submit.prevent="save">
    <h1>New voice</h1>
    <section class="panel">
      <h2>1. A sample</h2>
      <p>
        5 to 10 seconds of one person who speaks whole sentences, in a quiet room and in the way that the voice should
        sound. You can read this aloud:
      </p>
      <blockquote>
        Good morning. The sun is up, and the coffee is ready in the kitchen. Shall I open the curtains, or would you
        rather sleep a little longer?
      </blockquote>
      <div class="row">
        <button v-if="doing === 'recording'" type="button" class="main" @click="finish">
          Stop ({{ recorded.toFixed(1) }} s)
        </button>
        <button v-else type="button" :disabled="isBusy" @click="start">Record</button>
        <label class="row">
          or a file
          <input type="file" accept="audio/*,video/*" :disabled="isBusy" @change="choose" />
        </label>
      </div>
      <div v-if="sound" class="row">
        <label v-if="better" class="row">
          With
          <select v-model="isSimple">
            <option :value="false">{{ better.by }}</option>
            <option :value="true">RNNoise</option>
          </select>
        </label>
        <label class="row">
          Remove noise
          <input v-model.number="strength" type="range" min="0" max="100" step="5" />
          <output>{{ strength }} %</output>
        </label>
        <label class="row" title="Where nobody speaks, such as between words. A sound there can come into everything that the voice says">
          Quieter pauses
          <input v-model.number="pauses" type="range" min="0" max="100" step="5" />
          <output>{{ pauses }} %</output>
        </label>
      </div>
      <p v-if="sound && whyNot" class="warn">Noise is removed by RNNoise, which can leave soft sounds. {{ whyNot }}.</p>
      <p v-if="sound" class="dim">
        Listen to hear what changes. A sound between words comes into everything that the voice says, and quieter pauses
        can take it away. The level of speech is evened out, so that all voices are equally loud.
      </p>
      <div v-if="sound" class="row">
        <label class="row">From <input v-model.number="from" type="number" min="0" :max="to" step="0.1" /></label>
        <label class="row">
          to <input v-model.number="to" type="number" :min="from" :max="total.toFixed(1)" step="0.1" /> seconds
        </label>
        <button type="button" :disabled="!station" @click="listen">Listen</button>
        <button type="button" :disabled="isBusy || seconds > LONGEST_TO_WRITE" @click="attempt('writing', write)">
          Write the text again
        </button>
      </div>
      <p v-if="doing === 'writing'" class="dim" role="status">Removing noise, and writing what is said…</p>
    </section>
    <section class="panel">
      <h2>2. What is said in it</h2>
      <p class="dim">
        Only OmniVoice uses it. It must be exactly what is said, so correct it if that is needed. Leave it empty if
        it cannot be written, such as in a language that is not known here. OmniVoice then works without it.
      </p>
      <textarea v-model="text" rows="3" aria-label="What is said in the sample" :disabled="!sound" />
      <p v-if="advice" class="warn">{{ advice }}</p>
    </section>
    <section class="panel">
      <h2>3. Its name</h2>
      <input v-model="name" type="text" maxlength="60" aria-label="Name" placeholder="Such as Anna" />
      <label class="row">
        <input v-model="isAllowed" type="checkbox" />
        It is my own voice, or the person has allowed this
      </label>
      <div class="row">
        <button type="submit" class="main" :disabled="!canSave || isBusy || !maker">Make the voice</button>
        <span v-if="doing === 'saving'" class="dim" role="status">Saving…</span>
      </div>
    </section>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  </form>
</template>

<style scoped>
blockquote {
  margin: 0;
  padding-left: 1rem;
  border-left: 3px solid var(--line);
  font-size: 1.05rem;
}
input[type="number"] {
  width: 5.5rem;
}
output {
  min-width: 3.2rem;
  font-variant-numeric: tabular-nums;
}
</style>
