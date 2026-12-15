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
    <div class="app">
      <nav class="side" aria-label="Contents">
        <header>
          <h1>Audio</h1>
          <span v-if="status !== 'online'" class="warn">No connection</span>
          <span v-else-if="station?.state.isTalking" class="on">Microphone on</span>
        </header>
        <a
          v-for="{ view, title } in pages"
          :key="view"
          :href="addressOf(view)"
          class="item"
          :class="{ selected: section === view }"
        >
          {{ title }}
        </a>
      </nav>
      <main>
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
      </main>
    </div>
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
.app {
  display: grid;
  grid-template-columns: 15rem minmax(0, 1fr);
  height: 100vh;
}
.side {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 1rem;
  border-right: 1px solid var(--line);
  background: var(--panel);
}
header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 0.5rem;
}
.side h1 {
  font-size: 1.2rem;
}
header span {
  font-size: 0.85rem;
}
.on {
  color: var(--bad);
}
.item {
  margin: 0 -0.5rem;
  padding: 0.35rem 0.5rem;
  border-radius: 0.45rem;
  color: inherit;
}
.item:hover {
  background: var(--back);
  text-decoration: none;
}
.item.selected {
  background: var(--accent-back);
}
main {
  overflow-y: auto;
  padding: 1.5rem 2rem 4rem;
}
@media (max-width: 45rem) {
  .app {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
  }
  .side {
    flex-flow: row wrap;
    border-right: 0;
    border-bottom: 1px solid var(--line);
  }
  header {
    width: 100%;
    margin: 0;
  }
  .item {
    margin: 0;
  }
  main {
    padding: 1rem;
  }
}
</style>
