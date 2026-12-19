<script setup lang="ts">
// Whether answers are read aloud, beside "Hold to talk".
import Icon from "@mixion/ui/Icon.vue";
import type { ReadAloud } from "@mixion/ui/talk-logic";
import { computed } from "vue";
import { useVoice } from "./voice";

/** What the conversation says itself, and what counts. */
const { now, session } = defineProps<{ now: ReadAloud; /** None before it has begun. */ session?: string; disabled?: boolean }>();
const emit = defineEmits<{ choose: [value: "always" | "never"] }>();
const { isThere, leave } = useVoice();
const about = computed(() =>
  now === "always"
    ? "Answers are read aloud. Press to turn it off"
    : `${now === "spoken" ? "Only answers to what you say are read aloud" : "Answers are not read aloud"}. Press to read all of them`,
);
function choose() {
  const next = now === "always" ? "never" : "always";
  if (next === "never") leave(session);
  emit("choose", next);
}
</script>

<template>
  <button v-if="isThere" type="button" :aria-pressed="now === 'always'" :class="{ on: now === 'always' }" :title="about" aria-label="Read answers aloud" :disabled @click="choose">
    <Icon :name="now === 'never' ? 'speaker-slash' : 'speaker-high'" :filled="now === 'always'" />
  </button>
</template>

<style scoped>
.on {
  border-color: var(--accent);
  background: var(--accent-back);
  color: var(--accent);
}
</style>
