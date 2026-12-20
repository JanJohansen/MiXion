<script setup lang="ts">
// Voices, and the models for speech (DESIGN 14.11).
import { ApprovalGate, useStatus } from "@mixion/sdk/vue";
import { SETTINGS_URL } from "@mixion/ui/frame";
import Icon from "@mixion/ui/Icon.vue";
import { computed, ref } from "vue";
import ModelsView from "./ModelsView.vue";
import NewVoice from "./NewVoice.vue";
import { addressOf, useAudio } from "./store";
import TryView from "./TryView.vue";
import VoiceForm from "./VoiceForm.vue";
import VoicesView from "./VoicesView.vue";
import Workbench from "@mixion/ui/Workbench.vue";

const status = useStatus();
const { voices } = useAudio();

const readAddress = () => {
  const [view = "", ...id] = location.hash.slice(1).split("/");
  return { view: view || "try", id: id.join("/") };
};
const route = ref(readAddress());
window.addEventListener("hashchange", () => (route.value = readAddress()));

const pages = [
  { view: "try", title: "Try it", icon: "speaker-high" },
  { view: "voices", title: "Voices", icon: "waveform" },
  { view: "models", title: "Models", icon: "cpu" },
];
const section = computed(() => (["voice", "new-voice"].includes(route.value.view) ? "voices" : route.value.view));
</script>

<template>
  <ApprovalGate>
    <Workbench title="Audio" label="Contents" is-page>
      <template #status>
        <span v-if="status !== 'online'" class="warn">No connection</span>
      </template>
      <template #side>
        <div class="nav-list">
          <a
            v-for="{ view, title, icon } in pages"
            :key="view"
            :href="addressOf(view)"
            class="item nav-item"
            :class="{ selected: section === view }"
          >
            <Icon :name="icon" />
            <span>{{ title }}</span>
          </a>
          <a :href="SETTINGS_URL" class="item nav-item">
            <Icon name="microphone" />
            <span>Microphone and speaker</span>
          </a>
        </div>
      </template>
      <VoicesView v-if="route.view === 'voices'" />
      <NewVoice v-else-if="route.view === 'new-voice'" />
      <VoiceForm
        v-else-if="route.view === 'voice'"
        :id="route.id"
        :key="route.id"
        :is-there="voices.some(({ id }) => id === route.id)"
      />
      <ModelsView v-else-if="route.view === 'models'" />
      <TryView v-else />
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
.nav-list {
  display: grid;
  gap: 2px;
  padding-top: 0.2rem;
}
.side .item.nav-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  height: 1.85rem;
  padding: 0 0.55rem;
  font-weight: 500;
  color: var(--text-secondary);
}
.side .item.nav-item .icon {
  color: var(--text-muted);
  --icon: 0.95rem;
}
.side .item.nav-item.selected,
.side .item.nav-item.selected .icon {
  color: var(--accent);
}
</style>
