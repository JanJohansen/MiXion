<script setup lang="ts">
// Receives a stream when somebody asks for it, since what makes it only works while somebody does.
import type { Json, PortType, Sound, StreamType } from "@mixion/core";
import type { RemoteObject } from "@mixion/sdk";
import { onScopeDispose, ref, shallowRef } from "vue";
import { describeRate, formatNumber, formatTime } from "./text";
import ValueView from "./ValueView.vue";

const props = defineProps<{ object: RemoteObject; port: `ins.${string}` | `outs.${string}`; type: StreamType }>();

const MOST_TEXT = 10_000;
const MOST_RECORDS = 10;
const RATE_MS = 1000;

const isReceiving = ref(false);
/** It is open. Without it, the owner or the connection is away, or an in has no link. */
const isOpen = ref(false);
const problem = ref("");
/** Since the latest start. */
const text = ref("");
const records = shallowRef<{ key: number; time: number; value: Json }[]>([]);
const rate = ref("");
/** Of sound. */
const format = ref("");
let [frames, bytes, count] = [0, 0, 0];
let stopListening = () => {};
let timer: ReturnType<typeof setInterval> | undefined;

function onData(data: unknown, { time, start }: { time: number; start: boolean }) {
  if (props.type.type === "text") text.value = ((start ? "" : text.value) + data).slice(-MOST_TEXT);
  else if (props.type.type === "records") {
    records.value = [{ key: count++, time, value: data as Json }, ...records.value].slice(0, MOST_RECORDS);
  } else {
    frames++;
    if (props.type.type !== "audio") return void (bytes += (data as Uint8Array).length);
    const { sampleRate, channels, samples } = data as Sound;
    bytes += samples.byteLength;
    format.value = `${formatNumber(sampleRate / 1000)} kHz, ${channels === 1 ? "one channel" : `${channels} channels`}`;
  }
}
function start() {
  isReceiving.value = true;
  problem.value = text.value = rate.value = format.value = "";
  records.value = [];
  stopListening = props.object.port(props.port as `outs.${string}`).listen(onData, {
    onOpen: () => (isOpen.value = true),
    onClose: (code) => {
      isOpen.value = false;
      if (code !== "too_slow") return;
      stop();
      problem.value = "It was ended, since it was not received fast enough.";
    },
  });
  [frames, bytes] = [0, 0];
  timer = setInterval(() => {
    rate.value = describeRate(frames, bytes, RATE_MS);
    [frames, bytes] = [0, 0];
  }, RATE_MS);
}
function stop() {
  isReceiving.value = isOpen.value = false;
  clearInterval(timer);
  stopListening();
}
onScopeDispose(stop);
</script>

<template>
  <div class="stream">
    <div class="bar">
      <button type="button" :aria-pressed="isReceiving" @click="isReceiving ? stop() : start()">
        {{ isReceiving ? "Stop" : "Receive" }}
      </button>
      <span v-if="isReceiving && !isOpen" class="dim" role="status">Nobody sends it now</span>
      <span v-else-if="isReceiving && type.type !== 'text' && type.type !== 'records'" class="dim">
        {{ rate }}<template v-if="format">, {{ format }}</template>
      </span>
      <span v-if="problem" class="problem" role="alert">{{ problem }}</span>
    </div>
    <p v-if="text" class="text">{{ text }}</p>
    <ol v-if="type.type === 'records' && records.length > 0">
      <li v-for="{ key, time, value } in records" :key>
        <time class="dim">{{ formatTime(time) }}</time>
        <ValueView :type="type.items as PortType" :value />
      </li>
    </ol>
  </div>
</template>

<style scoped>
.stream {
  display: grid;
  gap: 0.45rem;
  min-width: 0;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
}
.text {
  max-height: 12rem;
  margin: 0;
  overflow-y: auto;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
ol {
  list-style: none;
  margin: 0;
  padding: 0;
}
li {
  display: flex;
  flex-wrap: wrap;
  gap: 0 1rem;
}
time {
  font-variant-numeric: tabular-nums;
}
</style>
