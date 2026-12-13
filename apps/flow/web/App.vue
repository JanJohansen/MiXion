<script setup lang="ts">
import { ApprovalGate, useStatus } from "@mixion/sdk/vue";
import { computed, nextTick, ref } from "vue";
import FlowEditor from "./FlowEditor.vue";
import FunctionEditor from "./FunctionEditor.vue";
import { newKey } from "./logic";
import { type FlowObject, useStore } from "./store";

const { hub, flows, lists, functions } = useStore();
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

/** The function that is being edited. An empty name is for a new one. */
const edited = ref<string | null>(null);
const functionName = (type = "") => /^function\.(.+)@\d+$/.exec(type)?.[1] ?? "";

const isNaming = ref(false);
const name = ref("");
const nameField = ref<HTMLInputElement>();
const problem = ref("");
async function startNaming() {
  isNaming.value = true;
  await nextTick();
  nameField.value?.focus();
}
async function create() {
  problem.value = "";
  const isTaken = (key: string) => flows.value.some(({ descriptor }) => descriptor.id.endsWith(`/${key}`));
  try {
    const flow = await hub.create("Flow@1", { key: newKey(name.value, isTaken), name: name.value.trim() });
    location.hash = `/${flow.id}`;
    name.value = "";
    isNaming.value = false;
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
async function removeFlow() {
  const { object, descriptor } = current.value!;
  if (!confirm(`Remove "${descriptor.name}"? This cannot be undone.`)) return;
  try {
    await object.remove();
    location.hash = "";
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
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
        <form v-if="isNaming" @submit.prevent="create" @keydown.esc="isNaming = false">
          <input ref="nameField" v-model="name" type="text" placeholder="Name of the flow" aria-label="Name of the flow" />
          <button type="submit" class="main" :disabled="!name.trim()">Create</button>
        </form>
        <button v-else type="button" class="quiet" :disabled="!canCreate" @click="startNaming">New flow</button>
        <span class="space" />
        <span v-if="STATUS_TEXT[status]" class="status">{{ STATUS_TEXT[status] }}</span>
        <button v-if="current" type="button" class="quiet" @click="removeFlow">Remove this flow</button>
        <a href="../explorer/">Explorer</a>
      </nav>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <FlowEditor
        v-if="current"
        :key="current.descriptor.id"
        :flow="current.object as unknown as FlowObject"
        :name="current.descriptor.name"
        :online="current.descriptor.online"
      >
        <template v-if="functions.object.value" #palette>
          <button type="button" @click="edited = ''">New function</button>
        </template>
        <template #item="{ type }">
          <button
            v-if="functions.list.value[functionName(type)]"
            type="button"
            class="quiet"
            :aria-label="`Edit the function ${functionName(type)}`"
            @click="edited = functionName(type)"
          >
            Edit
          </button>
        </template>
        <template #function="{ type }">
          <button v-if="functions.list.value[functionName(type)]" type="button" @click="edited = functionName(type)">
            Edit the function
          </button>
        </template>
      </FlowEditor>
      <main v-else class="dim">
        <p v-if="chosen">There is no flow with the address {{ chosen }}.</p>
        <p v-else-if="canCreate">There are no flows yet. Make one with “New flow”.</p>
        <p v-else>The flow server is not running, or this browser may not create flows.</p>
      </main>
      <FunctionEditor v-if="edited !== null && functions.object.value" :key="edited" :name="edited" @close="edited = null" />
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
