<script setup lang="ts">
// A button to talk with one agent, and its latest answer (DESIGN 14.11). The button fills the tile until
// there is something to read.
import { SETTINGS_URL, stationName } from "@mixion/ui/frame";
import Icon from "@mixion/ui/Icon.vue";
import { useTalk } from "@mixion/ui/talk";
import TalkAnswer from "@mixion/ui/TalkAnswer.vue";
import TalkButton from "@mixion/ui/TalkButton.vue";
import { computed, ref } from "vue";
import TileHead from "./TileHead.vue";

const props = defineProps<{ agent: string; icon: string; name: string }>();
const talk = useTalk(() => props.agent, () => stationName.value || `A tile for ${props.name}`);
const { isThere, station, session, isSpeaking, canRenew, hush, renew, handOver } = talk;

const isHeld = ref(false);
function press() {
  isHeld.value = true;
  talk.press();
}
function release() {
  isHeld.value = false;
  talk.release();
}
/** The button itself tells when to speak. */
const isStatusShown = computed(() => talk.status.value !== "" && !isHeld.value && !station.value?.isTalking);
const isQuiet = computed(
  () =>
    isThere.value && !session.value && !talk.heard.value && !talk.answer.value && !talk.problem.value && !isStatusShown.value && talk.asked.value.length === 0,
);
</script>

<template>
  <TileHead :icon :name>
    <button v-if="isSpeaking" type="button" class="silent plain" title="Stop reading aloud. The rest of the answer is still written" @click="hush">
      Be silent
    </button>
    <button
      v-if="session"
      type="button"
      class="round plain"
      aria-label="New conversation"
      title="New conversation. This one is still in Chat"
      :disabled="!canRenew"
      @click="renew"
    >
      <Icon name="plus" />
    </button>
    <a
      v-if="session"
      class="round"
      :href="`/apps/chat/#/session/${encodeURI(session)}`"
      aria-label="Open in Chat"
      title="Open in Chat"
      @click="handOver"
    >
      <Icon name="chat-circle" />
    </a>
  </TileHead>
  <div class="body" :class="{ quiet: isQuiet }">
    <div v-if="!isQuiet" class="said">
      <TalkAnswer :talk :has-actions="false" />
      <p v-if="!isThere" class="dim">This browser may not talk with agents yet. See <a :href="SETTINGS_URL">Settings</a>.</p>
    </div>
    <TalkButton class="hold touch" :state="station" :disabled="!isThere" @press="press" @release="release" />
  </div>
</template>

<style scoped>
.body {
  display: grid;
  flex: 1;
  grid-template-rows: minmax(0, 1fr) auto;
  gap: 0.75rem;
  min-height: 0;
}
.said {
  display: grid;
  gap: 0.4rem;
  align-content: start;
  padding: 0 0.25rem;
  overflow: auto;
  scrollbar-width: thin;
}
.silent {
  flex: none;
  height: 2.75rem;
  padding: 0 0.5rem;
  color: var(--accent);
}
.hold,
.dashboard .hold:hover:enabled {
  gap: 0.6rem;
  justify-content: center;
  background: color-mix(in srgb, var(--ai) 18%, var(--panel));
  color: var(--ai);
}
.dashboard .hold.held {
  background: var(--ai);
  color: light-dark(#ffffff, #06201c);
}
.hold :deep(svg) {
  width: 1.8rem;
  height: 1.8rem;
  stroke-width: 1.5;
}
/* The picture is as large as there is room for. */
.quiet {
  grid-template-rows: minmax(0, 1fr);
}
.quiet .hold {
  flex-direction: column;
  gap: 0.2rem;
  container-type: size;
}
.quiet .hold :deep(svg) {
  width: min(100cqh - 3.4rem, 60cqw);
  height: min(100cqh - 3.4rem, 60cqw);
  stroke-width: 1.2;
}
@container tile (width > 440px) {
  .body:not(.quiet) {
    grid-template: minmax(0, 1fr) / minmax(0, 1fr) 10rem;
  }
  .body:not(.quiet) .hold {
    flex-direction: column;
    gap: 0.2rem;
    container-type: size;
  }
  .body:not(.quiet) .hold :deep(svg) {
    width: min(100cqh - 3.4rem, 80cqw);
    height: min(100cqh - 3.4rem, 80cqw);
    stroke-width: 1.2;
  }
}
</style>
