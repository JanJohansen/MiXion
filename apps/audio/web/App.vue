<script setup lang="ts">
// Microphones, speakers and voices (DESIGN 14.11).
import { ApprovalGate, useHub, useStatus } from "@mixion/sdk/vue";
import { computed, ref, watch } from "vue";
import ModelsView from "./ModelsView.vue";
import NewVoice from "./NewVoice.vue";
import { addressOf, startStation, station, useAudio } from "./store";
import TalkView from "./TalkView.vue";
import TryView from "./TryView.vue";
import VoiceForm from "./VoiceForm.vue";
import VoicesView from "./VoicesView.vue";
import Workbench from "@mixion/ui/Workbench.vue";

const hub = useHub();
const status = useStatus();
const { voices } = useAudio();

const readAddress = () => {
  const [view = "", ...id] = location.hash.slice(1).split("/");
  return { view: view || "talk", id: id.join("/") };
};
const route = ref(readAddress());
window.addEventListener("hashchange", () => (route.value = readAddress()));

// It is there for as long as the app is open, whichever page is shown.
const isStarted = ref(false);
watch(
  status,
  (status) => {
    if (status !== "online" || isStarted.value) return;
    isStarted.value = true;
    void startStation(hub);
  },
  { immediate: true },
);
const pages = [
  { view: "talk", title: "Microphone and speaker" },
  { view: "try", title: "Try it" },
  { view: "voices", title: "Voices" },
  { view: "models", title: "Models" },
];
const section = computed(() => (["voice", "new-voice"].includes(route.value.view) ? "voices" : route.value.view));
</script>

<template>
  <ApprovalGate>
    <Workbench title="Audio" label="Contents" is-page>
      <template #status>
        <span v-if="status !== 'online'" class="warn">No connection</span>
        <span v-else-if="station?.state.isTalking" class="on">Microphone on</span>
      </template>
      <template #side>
        <a
          v-for="{ view, title } in pages"
          :key="view"
          :href="addressOf(view)"
          class="item"
          :class="{ selected: section === view }"
        >
          {{ title }}
        </a>
      </template>
      <TryView v-if="route.view === 'try'" />
      <VoicesView v-else-if="route.view === 'voices'" />
      <NewVoice v-else-if="route.view === 'new-voice'" />
      <VoiceForm
        v-else-if="route.view === 'voice'"
        :id="route.id"
        :key="route.id"
        :is-there="voices.some(({ id }) => id === route.id)"
      />
      <ModelsView v-else-if="route.view === 'models'" />
      <TalkView v-else />
    </Workbench>
  </ApprovalGate>
</template>

<style>
.page {
  display: grid;
  gap: 1.1rem;
  align-content: start;
  max-width: 46rem;
}
.page .panel {
  display: grid;
  gap: 0.7rem;
  padding: 1rem 1.2rem;
}
.page label {
  display: grid;
  gap: 0.25rem;
}
.page label.row,
.page .row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  align-items: center;
}
.page textarea {
  width: 100%;
  resize: vertical;
}
.warn {
  color: var(--warn);
}
</style>
<style scoped>
.on {
  color: var(--bad);
  font-size: 0.85rem;
}
</style>
