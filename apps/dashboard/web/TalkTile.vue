<script setup lang="ts">
// A button to talk with one agent, and its latest answer (DESIGN 14.11).
import { SETTINGS_URL, soundName } from "@mixion/ui/frame";
import { useTalk } from "@mixion/ui/talk";
import TalkAnswer from "@mixion/ui/TalkAnswer.vue";
import TalkButton from "@mixion/ui/TalkButton.vue";

const props = defineProps<{ agent: string; name: string }>();
const talk = useTalk(() => props.agent, () => soundName.value || `A tile for ${props.name}`);
const { isThere, station } = talk;
</script>

<template>
  <div class="said">
    <TalkAnswer :talk />
    <p v-if="!isThere" class="dim">This browser may not talk with agents yet. See <a :href="SETTINGS_URL">Settings</a>.</p>
  </div>
  <TalkButton class="button" :state="station" :disabled="!isThere" @press="talk.press" @release="talk.release" />
</template>

<style scoped>
.said {
  display: grid;
  flex: 1;
  gap: 0.5rem;
  align-content: start;
  overflow: auto;
}
.button {
  flex: none;
  justify-content: center;
  min-height: 2.6rem;
}
</style>
