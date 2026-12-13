<script setup lang="ts">
import { ApprovalGate, useStatus } from "@mixion/sdk/vue";
import { computed, nextTick, ref, shallowRef } from "vue";
import ExportDialog from "./ExportDialog.vue";
import {
  codeTypesIn,
  contentOf,
  devicesIn,
  type FlowFile,
  pluginsFor,
  readFlowFile,
  writeFlowFile,
} from "./files";
import FlowEditor from "./FlowEditor.vue";
import ImportDialog from "./ImportDialog.vue";
import { newKey } from "./logic";
import type { FlowContent } from "../shared/flow";
import { codeOf, type FlowObject, installedPlugins, useStore } from "./store";

const store = useStore();
const { hub, flows, lists } = store;
const status = useStatus();
const STATUS_TEXT = { online: "", waiting: "Not approved", connecting: "Connecting…", offline: "No connection" };

// The flow that is shown is a part of the address, so it can be bookmarked: #/plugin-flow/hall
const readAddress = () => decodeURIComponent(location.hash.replace(/^#\/?/, ""));
const chosen = ref(readAddress());
window.addEventListener("hashchange", () => (chosen.value = readAddress()));
const current = computed(() =>
  chosen.value ? flows.value.find(({ descriptor }) => descriptor.id === chosen.value) : flows.value[0],
);
const canCreate = computed(() => [...lists.offers.value.values()].some(({ type }) => type === "Flow@1"));

const isNaming = ref(false);
const name = ref("");
const nameField = ref<HTMLInputElement>();
const problem = ref("");
async function startNaming() {
  isNaming.value = true;
  await nextTick();
  nameField.value?.focus();
}
async function attempt(action: () => Promise<unknown>) {
  problem.value = "";
  try {
    await action();
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
async function create(name: string, draft?: FlowContent) {
  const isTaken = (key: string) => flows.value.some(({ descriptor }) => descriptor.id.endsWith(`/${key}`));
  const flow = await hub.create("Flow@1", { key: newKey(name, isTaken), name, ...(draft && { ins: { draft } }) });
  location.hash = `/${flow.id}`;
  isNaming.value = false;
}
const createEmpty = () =>
  attempt(async () => {
    await create(name.value.trim());
    name.value = "";
  });

const fileField = ref<HTMLInputElement>();
const imported = shallowRef<FlowFile | null>(null);
const importFlow = () =>
  attempt(async () => {
    const { files } = fileField.value!;
    const text = await files?.[0]?.text();
    fileField.value!.value = ""; // So that the same file can be chosen again.
    if (text !== undefined) imported.value = readFlowFile(text);
  });

interface Exported {
  name: string;
  key: string;
  draft: FlowContent;
}
const exported = shallowRef<Exported | null>(null);
const exportFlow = () =>
  attempt(async () => {
    const { object, descriptor } = current.value!;
    const draft = (await (object as unknown as FlowObject).ins.draft.get()) ?? {};
    const flow = { name: descriptor.name, key: descriptor.id.split("/")[1]!, draft };
    if (codeTypesIn(draft).length > 0) exported.value = flow;
    else await saveFile(flow, false);
  });
async function saveFile({ name, key, draft }: Exported, withCode: boolean) {
  const file: FlowFile = { name, draft, devices: {}, plugins: pluginsFor(draft, await installedPlugins(store)), code: {} };
  for (const id of devicesIn(draft)) {
    const found = lists.objects.value.get(id)?.descriptor;
    if (found) file.devices[id] = { name: found.name, type: found.type };
  }
  for (const type of withCode ? codeTypesIn(draft) : []) {
    const content = codeOf(store.functions, type);
    if (content) file.code[type] = contentOf(content);
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([writeFlowFile(file)], { type: "application/json" }));
  link.download = `${key}.flow.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
const removeFlow = () =>
  attempt(async () => {
    const { object, descriptor } = current.value!;
    if (!confirm(`Remove "${descriptor.name}"? This cannot be undone.`)) return;
    await object.remove();
    location.hash = "";
  });
</script>

<template>
  <ApprovalGate>
    <div class="app">
      <nav aria-label="Flows">
        <strong>Flows</strong>
        <a
          v-for="{ descriptor } in flows"
          :key="descriptor.id"
          :href="`#/${descriptor.id}`"
          :aria-current="descriptor.id === current?.descriptor.id ? 'page' : undefined"
        >
          {{ descriptor.name }}
        </a>
        <form v-if="isNaming" @submit.prevent="createEmpty" @keydown.esc="isNaming = false">
          <input ref="nameField" v-model="name" type="text" placeholder="Name of the flow" aria-label="Name of the flow" />
          <button type="submit" class="main" :disabled="!name.trim()">Create</button>
        </form>
        <template v-else>
          <button type="button" class="quiet" :disabled="!canCreate" @click="startNaming">New flow</button>
          <button type="button" class="quiet" :disabled="!canCreate" @click="fileField?.click()">Import</button>
        </template>
        <input ref="fileField" type="file" accept=".json" hidden aria-label="File with a flow" @change="importFlow" />
        <span class="space" />
        <span v-if="STATUS_TEXT[status]" class="status">{{ STATUS_TEXT[status] }}</span>
        <template v-if="current">
          <button type="button" class="quiet" title="Save the draft in a file, which can be imported on another hub" @click="exportFlow">
            Export
          </button>
          <button type="button" class="quiet" @click="removeFlow">Remove this flow</button>
        </template>
        <a href="../explorer/">Explorer</a>
      </nav>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <FlowEditor
        v-if="current"
        :key="current.descriptor.id"
        :flow="current.object as unknown as FlowObject"
        :name="current.descriptor.name"
        :online="current.descriptor.online"
      />
      <main v-else class="dim">
        <p v-if="chosen">There is no flow with the address {{ chosen }}.</p>
        <p v-else-if="canCreate">There are no flows yet. Make one with “New flow”.</p>
        <p v-else>The flow server is not running, or this browser may not create flows.</p>
      </main>
      <ExportDialog
        v-if="exported"
        :name="exported.name"
        :types="codeTypesIn(exported.draft)"
        :save="(withCode) => saveFile(exported!, withCode)"
        @close="exported = null"
      />
      <ImportDialog v-if="imported" :file="imported" :create @close="imported = null" />
    </div>
  </ApprovalGate>
</template>

<style scoped>
.app {
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr);
  height: 100vh;
}
nav {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem 0.5rem;
  align-items: center;
  padding: 0.4rem 1rem;
  border-bottom: 1px solid var(--line);
}
nav strong {
  margin-right: 0.5rem;
}
nav a {
  padding: 0.2rem 0.6rem;
  border-radius: 0.45rem;
  color: inherit;
}
nav a[aria-current] {
  background: var(--accent-back);
  color: var(--accent);
}
form {
  display: flex;
  gap: 0.3rem;
}
.space {
  flex: 1;
}
.status {
  color: var(--warn);
}
.app > .problem {
  padding: 0.4rem 1rem;
}
.app > .editor {
  grid-row: 3;
}
main {
  display: grid;
  grid-row: 3;
  place-content: center;
}
@media (max-width: 60rem) {
  .app {
    height: auto;
  }
}
</style>
