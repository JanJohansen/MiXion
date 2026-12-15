<script setup lang="ts">
// Hold it to ask something, and the answer is read aloud. Pressing it interrupts the voice.
import TalkButton from "@mixion/ui/TalkButton.vue";
import { type Ask, useVoice } from "./voice";

const { ask } = defineProps<{ ask: Ask; disabled?: boolean }>();
const { line, isThere, press, release, hush } = useVoice();
</script>

<template>
  <template v-if="isThere">
    <button v-if="line && line.state.mouth !== 'idle'" type="button" title="Stop reading aloud" @click="hush">
      Be silent
    </button>
    <TalkButton :state="line?.station.state ?? null" :disabled @press="press(ask)" @release="release" />
  </template>
</template>
