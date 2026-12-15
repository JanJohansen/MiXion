<script setup lang="ts">
// One voice: what is said in its sample, and its settings for each model.
import type { Json, PortType } from "@mixion/core";
import { useHub, useValue } from "@mixion/sdk/vue";
import { readWav } from "@mixion/speech/wav";
import ValueControl from "@mixion/ui/ValueControl.vue";
import { VoiceLine } from "@mixion/ui/voice-line";
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import { adviceOn } from "./recording";
import { addressOf, station, useAudio } from "./store";

const { id } = defineProps<{ id: string; isThere: boolean }>();
type Settings = Record<string, Record<string, Json>>;
type Field = PortType & { default?: Json; label?: string; description?: string };

const hub = useHub();
const { voices, speakers } = useAudio();
const item = computed(() => voices.value.find((voice) => voice.id === id));
const voice = computed(() => item.value?.object);
const { value: text } = useValue(() => voice.value?.outs.text);
const { value: seconds } = useValue(() => voice.value?.outs.seconds);
const { value: given } = useValue(() => voice.value?.outs.settings);
const settings = computed(() => (given.value ?? {}) as Settings);

/** What can be set for each model. */
const fields = ref<Record<string, Record<string, Field>>>({});
watch(
  speakers,
  (all, _, onCleanup) => {
    const stops = all.map(({ id, object }) =>
      object.outs.settings.subscribe((given) => {
        fields.value = { ...fields.value, [id]: (given ?? {}) as Record<string, Field> };
      }),
    );
    onCleanup(() => {
      for (const stop of stops) stop();
    });
  },
  { immediate: true },
);

const problem = ref("");
async function attempt(action: () => Promise<unknown>) {
  problem.value = "";
  try {
    await action();
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
const valueIn = (event: Event) => (event.target as HTMLInputElement | HTMLTextAreaElement).value;
const saveText = (event: Event) =>
  attempt(() => voice.value!.calls.save({ text: valueIn(event), settings: settings.value }));
const set = (model: string, name: string, value: Json) =>
  attempt(() =>
    voice.value!.calls.save({
      text: text.value!,
      settings: { ...settings.value, [model]: { ...settings.value[model], [name]: value } },
    }),
  );
const rename = (event: Event) => attempt(() => voice.value!.calls.rename({ name: valueIn(event) }));
function remove() {
  if (!confirm("Remove this voice?")) return;
  void attempt(async () => {
    await voice.value!.calls.remove();
    location.hash = addressOf("voices");
  });
}
const listen = () =>
  attempt(async () => {
    await station.value!.allowSound();
    const { wav } = await voice.value!.calls.listen();
    line.value?.hush();
    station.value!.silence();
    station.value!.play(readWav(Uint8Array.from(atob(wav), (letter) => letter.charCodeAt(0))));
  });

// --- Trying it ---

const line = shallowRef<VoiceLine | null>(null);
const words = ref("The lamp in the hall is on, and the kitchen window is still open. Shall I turn down the heating?");
const model = ref("");
let isGone = false;
VoiceLine.open(hub, "Try a voice", () => {}).then(
  async (opened) => {
    if (isGone) return opened.close();
    await opened.mouth.ins.voice.set(id);
    line.value = opened;
  },
  (error: Error) => (problem.value = error.message),
);
onScopeDispose(() => {
  isGone = true;
  void line.value?.close();
});
const say = () =>
  attempt(async () => {
    line.value!.hush();
    void line.value!.station.allowSound();
    await line.value!.mouth.ins.model.set(model.value || null);
    await line.value!.say(words.value);
  });
</script>

<template>
  <p v-if="!isThere || !item" class="page dim">This voice is not there.</p>
  <article v-else class="page">
    <h1>{{ item.descriptor.name }}</h1>
    <section class="panel">
      <label>
        Name
        <input type="text" maxlength="60" :value="item.descriptor.name" @change="rename" />
      </label>
      <label>
        What is said in the sample
        <textarea rows="3" :value="text ?? ''" @change="saveText" />
      </label>
      <p v-if="adviceOn(text ?? '', 5)" class="warn">{{ adviceOn(text ?? "", 5) }}</p>
      <div class="row">
        <button type="button" :disabled="!station" @click="listen">Listen to the sample</button>
        <span class="dim">{{ seconds }} s</span>
      </div>
    </section>
    <section v-for="{ id: key, descriptor } in speakers" :key class="panel">
      <h2>With {{ descriptor.name }}</h2>
      <label v-for="(field, name) in fields[key] ?? {}" :key="name">
        {{ field.label ?? name }}
        <ValueControl
          :type="field"
          :value="settings[key]?.[name] ?? field.default"
          :label="`${descriptor.name}, ${field.label ?? name}`"
          @change="(value) => set(key, String(name), value)"
        />
        <small v-if="field.description" class="dim">{{ field.description }}</small>
      </label>
      <p v-if="Object.keys(fields[key] ?? {}).length === 0" class="dim">It has no settings.</p>
    </section>
    <form class="panel" @submit.prevent="say">
      <h2>Try it</h2>
      <textarea v-model="words" rows="2" aria-label="Text" />
      <div class="row">
        <label class="row">
          With
          <select v-model="model">
            <option value="">the best model that is ready</option>
            <option v-for="{ id: key, descriptor } in speakers" :key :value="key">{{ descriptor.name }}</option>
          </select>
        </label>
        <button type="submit" class="main" :disabled="!line || !words.trim()">Read aloud</button>
        <button v-if="line && line.state.mouth !== 'idle'" type="button" @click="line.hush()">Stop</button>
        <span v-if="line?.state.spokeAfter" class="dim">
          {{ line.state.spokenBy }} began after {{ line.state.spokeAfter.toFixed(2) }} s.
        </span>
      </div>
      <p v-if="line?.state.problem" class="problem" role="alert">{{ line.state.problem }}</p>
    </form>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <p><button type="button" class="quiet" @click="remove">Remove</button></p>
  </article>
</template>
