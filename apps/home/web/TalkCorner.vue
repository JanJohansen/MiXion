<script setup lang="ts">
// The button to talk with an agent or with flows, which is on every page, and what is said beside it.
import Icon from "@mixion/ui/Icon.vue";
import { useTalk } from "@mixion/ui/talk";
import TalkAnswer from "@mixion/ui/TalkAnswer.vue";
import TalkButton from "@mixion/ui/TalkButton.vue";
import { computed, onScopeDispose, ref, watch } from "vue";
import { HOME, SETTINGS } from "./address";
import { nameOfStation } from "./audio";
import { useStore } from "./store";

defineOptions({ inheritAttrs: false });
const { lists, partner, audio } = useStore();
const talk = useTalk(() => partner.value, () => nameOfStation.value);
/** The audio goes to the flows that are linked to this browser. */
const isForFlows = computed(() => partner.value === "");
const state = computed(() => (isForFlows.value ? audio.station.value?.state : talk.station.value) ?? null);
const isReady = computed(() => (isForFlows.value ? audio.station.value !== null : talk.isThere.value));
const name = computed(() => lists.objects.value.get(partner.value)?.descriptor.name);

const problem = computed(() => {
  if (!isForFlows.value && !name.value) return "The agent that was chosen is not there any more";
  // The speaker can be used by a flow at any time.
  const ofStation = audio.station.value?.state.problem ?? "";
  if (ofStation === "Nobody listens to this microphone") return "No flow listens to this browser";
  return ofStation;
});
const isFlowTalking = computed(() => isForFlows.value && (state.value?.isTalking || state.value?.microphone === "opening"));

// --- What is beside it goes away by itself, unless somebody must answer ---

const AWAY_MS = 30_000;
const isShown = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
const isActive = computed(() => talk.isActive.value || isFlowTalking.value);
const trouble = computed(() => talk.problem.value || problem.value);
watch([isActive, trouble, talk.isHere], ([isActive, trouble, isHere], [, before, wasHere]) => {
  clearTimeout(timer);
  // Chat shows it now.
  if (wasHere && !isHere) return void (isShown.value = false);
  // A problem that somebody has seen and closed does not come back by itself.
  if (isActive || (trouble && trouble !== before)) isShown.value = true;
  if (!isActive) timer = setTimeout(() => (isShown.value = false), AWAY_MS);
});
onScopeDispose(() => clearTimeout(timer));

function press() {
  if (!isForFlows.value) return name.value ? talk.press() : void (isShown.value = true);
  void audio.station.value?.press();
}
function release() {
  if (!isForFlows.value) return void (name.value && talk.release());
  audio.station.value?.release();
}
</script>

<template>
  <TalkButton
    class="corner"
    is-icon
    :state
    :disabled="!isReady"
    :title="isForFlows ? 'Hold to talk with the flows' : `Hold to talk with ${name ?? 'an agent'}`"
    @press="press"
    @release="release"
  />
  <Teleport to="body">
    <section v-if="isShown" class="beside" aria-label="What was said" v-bind="$attrs">
      <header>
        <b>{{ isForFlows ? "Flows" : (name ?? "Nobody") }}</b>
        <button type="button" class="plain" aria-label="Close" @click="isShown = false"><Icon name="x" /></button>
      </header>
      <p v-if="isFlowTalking" class="dim" role="status">{{ state?.isTalking ? "Speak now" : "Wait…" }}</p>
      <TalkAnswer v-if="!isForFlows" :talk />
      <p v-if="problem" class="problem" role="alert">
        {{ problem }}
        <a v-if="!isForFlows && !name" :href="`#/${HOME}${SETTINGS}`">Settings</a>
      </p>
    </section>
  </Teleport>
</template>

<style scoped>
.corner {
  flex: none;
  justify-content: center;
  height: 2.9rem;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: none;
  color: var(--dim);
  font-size: 1.3rem;
}
.corner:hover:not(:disabled) {
  color: var(--text);
}
.beside {
  position: fixed;
  z-index: 10;
  bottom: 2.4rem;
  left: 3.9rem;
  display: grid;
  gap: 0.6rem;
  width: min(26rem, calc(100vw - 5rem));
  max-height: min(34rem, 75dvh);
  padding: 0.7rem 1rem 0.9rem;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 0.8rem;
  background: var(--panel);
  box-shadow: 0 0.6rem 2rem rgb(0 0 0 / 25%);
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.plain {
  border: 0;
  background: none;
  color: var(--dim);
}
@media (max-width: 50rem) {
  .corner {
    flex: 1 0 2.9rem;
  }
  .beside {
    right: 0.6rem;
    bottom: calc(3.6rem + env(safe-area-inset-bottom));
    left: 0.6rem;
    width: auto;
  }
}
</style>
