<script setup lang="ts">
import { ApprovalGate, useStatus } from "@mixion/sdk/vue";
import Icon from "@mixion/ui/Icon.vue";
import Workbench from "@mixion/ui/Workbench.vue";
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
    <Workbench title="Flows" label="Flows and nodes">
      <template #status>
        <span v-if="STATUS_TEXT[status]" class="warn">{{ STATUS_TEXT[status] }}</span>
      </template>
      <template #side>
        <form v-if="isNaming" @submit.prevent="createEmpty" @keydown.esc="isNaming = false">
          <input ref="nameField" v-model="name" type="text" placeholder="Name of the flow" aria-label="Name of the flow" />
          <button type="submit" class="main" :disabled="!name.trim()">Create</button>
        </form>
        <div v-else class="new">
          <button type="button" :disabled="!canCreate" @click="startNaming"><Icon name="plus" />New flow</button>
          <button type="button" :disabled="!canCreate" @click="fileField?.click()"><Icon name="upload-simple" />Import</button>
        </div>
        <input ref="fileField" type="file" accept=".json" hidden aria-label="File with a flow" @change="importFlow" />
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <div class="flows">
          <a
            v-for="{ descriptor } in flows"
            :key="descriptor.id"
            :href="`#/${descriptor.id}`"
            class="item"
            :class="{ selected: descriptor.id === current?.descriptor.id }"
            :aria-current="descriptor.id === current?.descriptor.id ? 'page' : undefined"
          >
            <Icon name="flow-arrow" />
            <span>{{ descriptor.name }}</span>
          </a>
        </div>
        <!-- The editor of the flow puts its nodes here. -->
        <div id="palette" class="palette" />
      </template>

      <FlowEditor
        v-if="current"
        :key="current.descriptor.id"
        :flow="current.object as unknown as FlowObject"
        :name="current.descriptor.name"
        :online="current.descriptor.online"
      >
        <button type="button" title="Save the draft in a file, which can be imported on another hub" @click="exportFlow">Export</button>
        <button type="button" aria-label="Remove this flow" title="Remove this flow" @click="removeFlow"><Icon name="trash" /></button>
      </FlowEditor>
      <div v-else class="dim nothing">
        <p v-if="chosen">There is no flow with the address {{ chosen }}.</p>
        <p v-else-if="canCreate">There are no flows yet. Make one with “New flow”.</p>
        <p v-else>The flow server is not running, or this browser may not create flows.</p>
      </div>
      <ExportDialog
        v-if="exported"
        :name="exported.name"
        :types="codeTypesIn(exported.draft)"
        :save="(withCode) => saveFile(exported!, withCode)"
        @close="exported = null"
      />
      <ImportDialog v-if="imported" :file="imported" :create @close="imported = null" />
    </Workbench>
  </ApprovalGate>
</template>

<style scoped>
form,
.new {
  display: flex;
  gap: 0.4rem;
}
form input {
  flex: 1;
  min-width: 0;
}
.flows {
  flex: none;
  max-height: 35%;
  overflow-y: auto;
}
.item {
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.5rem;
  align-items: center;
}
.item .icon {
  color: var(--dim);
}
.item span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.selected,
.selected .icon {
  color: var(--accent);
}
.palette {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding-top: 0.6rem;
  border-top: 1px solid var(--line);
}
.nothing {
  display: grid;
  place-content: center;
  height: 100%;
}
</style>
