<script setup lang="ts">
// Opens the history of a port, and lets somebody record it. It is not there without a Recorder
// or history, or for ports that cannot be recorded.
import type { ResolvedType } from "@mixion/core";
import { computed, nextTick, ref } from "vue";
import HistoryView from "./HistoryView.vue";
import type { ObjectItem } from "./lists";
import { useRecorder } from "./recorder";
import { isRecordable } from "./recording";
import RecordForm from "./RecordForm.vue";
import { portTypeOf } from "./text";

const props = defineProps<{ item: ObjectItem; type: ResolvedType; port: string }>();

const { recorder, about } = useRecorder();
const dialog = ref<HTMLDialogElement>();
const isOpen = ref(false);
const portType = computed(() => portTypeOf(props.type, props.port));
const hasHistory = computed(() => props.item.descriptor.recorded.includes(props.port));
const isShown = computed(
  () => portType.value && isRecordable(portType.value) && (hasHistory.value || recorder.value !== undefined),
);
const isRecorded = computed(() => hasHistory.value || about(props.item.descriptor, props.port).found !== null);

async function open() {
  isOpen.value = true;
  await nextTick();
  dialog.value!.showModal();
}
</script>

<template>
  <button v-if="isShown" type="button" class="quiet" @click="open">{{ isRecorded ? "History…" : "Record…" }}</button>
  <dialog v-if="isOpen" ref="dialog" class="panel" :aria-label="`History of ${port}`" @close="isOpen = false">
    <header>
      <h2>
        {{ item.descriptor.name }} <code class="dim">{{ port }}</code>
      </h2>
      <button type="button" class="quiet" @click="dialog?.close()">Close</button>
    </header>
    <HistoryView v-if="isRecorded" :key="String(hasHistory)" :object="item.object" :port :type="portType!" />
    <RecordForm :descriptor="item.descriptor" :port :type="portType!" />
  </dialog>
</template>

<style scoped>
dialog {
  width: min(54rem, calc(100vw - 2rem));
  max-height: 90vh;
  padding: 1.25rem;
  color: inherit;
  text-align: left;
}
dialog[open] {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.1rem;
}
dialog::backdrop {
  background: #0007;
}
header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}
button {
  white-space: nowrap;
}
</style>
