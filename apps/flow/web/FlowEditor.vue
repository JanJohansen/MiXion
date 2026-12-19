<script setup lang="ts">
// The editor of one flow: the palette, the diagram and what is selected.
import { useValue } from "@mixion/sdk/vue";
import { computed, onScopeDispose, ref, useTemplateRef, watch } from "vue";
import { type FlowContent, isShared } from "../shared/flow";
import CodeEditor from "./CodeEditor.vue";
import Canvas, { type Selection } from "./Canvas.vue";
import Inspector from "./Inspector.vue";
import { addNode, type Change, isDeployed, type Point, removeItems, updateNodes, versionText } from "./logic";
import Palette, { type PaletteItem } from "./Palette.vue";
import SharedValueDialog from "./SharedValueDialog.vue";
import { codeOf, type FlowObject, useDraft, useStore } from "./store";
import { cleanFolder, foldersOf } from "./tree";

const props = defineProps<{ flow: FlowObject; name: string; online: boolean }>();

const { hub, around, flows, functions, sharedValues, folderOf, hasFolders, hasAgents } = useStore();
const { draft, isLoaded, problem, change, undo, redo, canUndo, canRedo } = useDraft(props.flow);
const { value: active } = useValue<FlowContent>(props.flow.outs.active);
const { value: status } = useValue(props.flow.outs.status);
const { value: problems } = useValue<Record<string, string>>(props.flow.outs.problems);
const { value: hasMandate } = useValue<boolean>(props.flow.outs.hasMandate);
const { value: deployedBy } = useValue<{ device: string; agent?: string }>(props.flow.outs.deployedBy);
const { value: autostart } = useValue<boolean>(props.flow.ins.autostart);

const isRunning = computed(() => status.value !== null && status.value !== "stopped");
const isUpToDate = computed(() => isDeployed(draft.value, active.value));
const isEmpty = computed(() => Object.keys(draft.value.nodes ?? {}).length === 0);
const STATUS_TEXT = { stopped: "Stopped", starting: "Starting…", running: "Running", problem: "Runs with problems" };

// --- What it is called, and where it is in the list ---

const folders = computed(() => foldersOf(flows.value.map(({ descriptor: { id } }) => ({ folder: folderOf(id) }))));
async function attempt(action: () => Promise<unknown>): Promise<void> {
  message.value = "";
  await action().catch((error: Error) => (message.value = error.message));
}
const rename = (event: Event) =>
  attempt(async () => {
    const field = event.target as HTMLInputElement;
    const name = field.value.trim();
    if (name) await props.flow.calls.rename({ name });
    else field.value = props.name;
  });
const move = (event: Event) =>
  attempt(async () => {
    const field = event.target as HTMLInputElement;
    field.value = cleanFolder(field.value);
    await props.flow.ins.folder.set(field.value);
  });

const NOTHING: Selection = { nodes: [], links: [] };
const selection = ref<Selection>(NOTHING);
// Somebody else may have removed it.
watch(draft, ({ nodes = {}, links = {} }) => {
  const kept = {
    nodes: selection.value.nodes.filter((id) => nodes[id]),
    links: selection.value.links.filter((id) => links[id]),
  };
  const isSame = kept.nodes.length === selection.value.nodes.length && kept.links.length === selection.value.links.length;
  if (!isSame) selection.value = kept;
});

const message = ref("");
/** What was done, when it cannot be seen here. */
const notice = ref("");
const canvas = useTemplateRef("canvas");
const edit = (given: Change) => {
  message.value = "";
  notice.value = "";
  void change(given);
};
function add(item: PaletteItem, place: Point = canvas.value!.middle()) {
  const { id, change } = addNode(draft.value, item.node, item.label, place, around);
  edit(change);
  selection.value = { nodes: [id], links: [] };
}
function remove() {
  const { nodes, links } = selection.value;
  selection.value = NOTHING;
  edit(removeItems(draft.value, nodes, links));
}

/** The code that is being edited. Without a type, it is for a new function or script. */
const edited = ref<{ kind: "function" | "script"; type?: string; node?: string } | null>(null);
const canCode = computed(() => functions.object.value !== undefined);
const hasCode = (type: string | undefined) => codeOf(functions, type) !== undefined;
const editCode = (type: string, node?: string) =>
  (edited.value = { kind: type.startsWith("script.") ? "script" : "function", type, ...(node && { node }) });
function useCode({ type, name, isEverywhere }: { type: string; name: string; isEverywhere: boolean }) {
  const { node, type: before } = edited.value!;
  if (!before) add({ id: type, label: name, hint: "", node: { create: type } });
  else if (isEverywhere || node) void update(type, isEverywhere ? undefined : node);
}

/** The shared value that is being edited. Without an id, it is a new one. */
const editedValue = ref<{ id?: string } | null>(null);
const isSharedValue = (object: string | undefined) => isShared(around.typeOfObject(object ?? "") ?? "");

/** Gives one node this version of its type, or all nodes in all flows. */
async function update(type: string, node?: string) {
  const newest = await hub.describe(type);
  if (node) {
    const change = updateNodes(draft.value, newest, node);
    if (change) edit(change);
    return;
  }
  const failed: string[] = [];
  let [nodes, changed] = [0, 0];
  for (const { object, descriptor } of flows.value) {
    const isThis = descriptor.id === props.flow.id;
    const { ins } = object as unknown as FlowObject;
    try {
      const content = isThis ? draft.value : ((await ins.draft.get()) ?? {});
      const change = updateNodes(content, newest);
      if (!change) continue;
      if (isThis) edit(change);
      else await ins.draft.patch(change);
      nodes += Object.keys(change.nodes ?? {}).length;
      changed++;
    } catch {
      failed.push(descriptor.name);
    }
  }
  if (failed.length > 0) message.value = `These flows could not be changed: ${failed.join(", ")}`;
  const count = (number: number, one: string) => `${number} ${one}${number === 1 ? "" : "s"}`;
  notice.value = `${count(nodes, "node")} in ${count(changed, "flow")} updated to ${versionText(type)}. It is used after a deploy.`;
}

const isBusy = ref(false);
async function run(name: "deploy" | "start" | "stop") {
  isBusy.value = true;
  message.value = "";
  notice.value = "";
  try {
    await props.flow.calls[name]();
  } catch (error) {
    message.value = (error as Error).message;
  } finally {
    isBusy.value = false;
  }
}

function onKey(event: KeyboardEvent) {
  const isTyping = (event.target as Element).closest("input, textarea, select, dialog");
  if (isTyping) return;
  const isCommand = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (key === "delete" || key === "backspace") remove();
  else if (isCommand && (key === "y" || (key === "z" && event.shiftKey))) void redo();
  else if (isCommand && key === "z") void undo();
  else return;
  event.preventDefault();
}
window.addEventListener("keydown", onKey);
onScopeDispose(() => window.removeEventListener("keydown", onKey));

/** "draft.links.l1" selects the link. */
function show(place: string) {
  const [kind, id = ""] = place.replace("draft.", "").split(".");
  selection.value = kind === "nodes" ? { nodes: [id], links: [] } : { nodes: [], links: [id] };
}
</script>

<template>
  <div class="editor">
    <header class="bar">
      <h1>{{ name }}</h1>
      <span class="status" :class="status">{{ status ? STATUS_TEXT[status] : "" }}</span>
      <span v-if="active && !isUpToDate" class="chip warn">changes not deployed</span>
      <span class="space" />
      <button type="button" :disabled="!canUndo" title="Ctrl+Z" @click="undo">Undo</button>
      <button type="button" :disabled="!canRedo" title="Ctrl+Y" @click="redo">Redo</button>
      <button v-if="isRunning" type="button" :disabled="isBusy || !online" @click="run('stop')">Stop</button>
      <button v-else-if="active" type="button" :disabled="isBusy || !online" @click="run('start')">Start</button>
      <button
        type="button"
        class="main"
        :disabled="isBusy || !online || (isEmpty && !active) || (isUpToDate && status === 'running' && hasMandate !== false)"
        @click="run('deploy')"
      >
        Deploy
      </button>
      <slot />
    </header>
    <p v-if="!online" class="note" role="status">The flow server is not running, so nothing can be changed.</p>
    <p v-else-if="active && hasMandate === false" class="note" role="status">
      This flow was deployed by an older version of MiXion, and may do everything. Deploy it again, and it may only do what
      you may do.
    </p>
    <p v-if="problem || message" class="note problem" role="alert">{{ problem || message }}</p>

    <p v-else-if="notice" class="note" role="status">{{ notice }}</p>

    <Teleport defer to="#palette">
      <Palette @add="add">
        <template #item="{ type, object, label }">
          <button v-if="isSharedValue(object)" type="button" class="quiet" :aria-label="`Edit ${label}`" @click="editedValue = { id: object! }">
            Edit
          </button>
          <button
            v-else-if="type && hasCode(type)"
            type="button"
            class="quiet"
            :aria-label="`Edit ${label}`"
            @click="editCode(type)"
          >
            Edit
          </button>
        </template>
        <div class="new">
          <button v-if="sharedValues" type="button" @click="editedValue = {}">New shared value</button>
          <template v-if="canCode">
            <button type="button" @click="edited = { kind: 'script' }">New script</button>
            <button type="button" @click="edited = { kind: 'function' }">New function</button>
          </template>
        </div>
      </Palette>
    </Teleport>
    <Canvas
      v-if="isLoaded"
      ref="canvas"
      class="canvas"
      :flow
      :draft
      :active
      :is-running
      :problems="problems ?? {}"
      :selection
      @change="edit"
      @select="selection = $event"
      @add="add"
      @message="message = $event"
    />
    <Inspector class="inspector" :flow :draft :problems="problems ?? {}" :selection @change="edit" @remove="remove" @update="update">
      <h2>Flow</h2>
      <label class="field">
        Name
        <input type="text" :value="name" :disabled="!online || !hasFolders" @change="rename" />
      </label>
      <label class="field">
        Folder
        <input
          type="text"
          :value="folderOf(flow.id)"
          :disabled="!online || !hasFolders"
          list="folders"
          placeholder="Such as Light/Hall"
          maxlength="200"
          @change="move"
        />
        <datalist id="folders"><option v-for="folder in folders" :key="folder" :value="folder" /></datalist>
      </label>
      <label>
        <input
          type="checkbox"
          :checked="autostart ?? true"
          :disabled="!online"
          @change="flow.ins.autostart.set(($event.target as HTMLInputElement).checked)"
        />
        Start by itself when MiXion starts
      </label>
      <p v-if="active && hasMandate && deployedBy" class="dim">
        It was deployed by
        {{ deployedBy.agent ? `the agent ${deployedBy.agent}` : deployedBy.device === hub.uid ? "this browser" : deployedBy.device }},
        and may do the same as that.
      </p>
      <section v-if="problems && Object.keys(problems).length > 0">
        <h3>Problems</h3>
        <ul>
          <li v-for="(text, place) in problems" :key="place">
            <button type="button" class="quiet" @click="show(String(place))">
              {{ String(place).replace(/^(draft\.)?(nodes|links)\./, "") }}
            </button>
            <span class="problem">{{ text }}</span>
            <small v-if="!String(place).startsWith('draft.')" class="dim"> (in the active flow)</small>
          </li>
        </ul>
      </section>
      <p v-else class="dim">Select a node or a link to see and change it.</p>
      <p v-if="hasAgents">
        <a :href="`../chat/#/flow/${encodeURI(flow.id)}`" title="Opens Chat, where you write what you want. Nothing is deployed before you have said yes">Help me change this flow</a>
      </p>
      <template #code="{ type, object, id }">
        <button v-if="isSharedValue(object)" type="button" @click="editedValue = { id: object! }">Edit the shared value</button>
        <button v-else-if="type && hasCode(type)" type="button" @click="editCode(type, id)">
          {{ type.startsWith("script.") ? "Edit the script" : "Edit the function" }}
        </button>
      </template>
    </Inspector>
    <CodeEditor
      v-if="edited"
      :kind="edited.kind"
      :type="edited.type"
      :is-from-node="edited.node !== undefined"
      @close="edited = null"
      @saved="useCode"
    />
    <SharedValueDialog
      v-if="editedValue"
      :id="editedValue.id"
      @close="editedValue = null"
      @made="({ id, name }) => add({ id, label: name, hint: '', node: { object: id } })"
    />
  </div>
</template>

<style scoped>
.editor {
  display: grid;
  grid-template: auto auto auto minmax(0, 1fr) / minmax(0, 1fr) 20rem;
  height: 100%;
}
.bar {
  grid-column: 1 / -1;
  grid-row: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 0.6rem;
  align-items: center;
  padding: 0.55rem 1rem;
  background: var(--panel);
  border-bottom: 1px solid var(--line);
}
.bar h1 {
  font-size: 1.1rem;
}
.space {
  flex: 1;
}
.status {
  color: var(--dim);
}
.status.running {
  color: var(--good);
}
.status.problem {
  color: var(--bad);
}
.note {
  grid-column: 1 / -1;
  padding: 0.5rem 1rem;
  background: var(--panel);
  border-bottom: 1px solid var(--line);
}
.canvas,
.inspector {
  grid-row: 4;
}
.new {
  display: grid;
  gap: 0.4rem;
}
.inspector {
  background: var(--panel);
  border-left: 1px solid var(--line);
}
section {
  padding-top: 0.9rem;
  border-top: 1px solid var(--line);
}
.field {
  display: grid;
  gap: 0.2rem;
}
.field input {
  width: 100%;
}
h3 {
  font-size: 0.95rem;
}
ul {
  display: grid;
  gap: 0.4rem;
  margin: 0.4rem 0 0;
  padding: 0;
  list-style: none;
}
li button {
  padding: 0;
  margin-right: 0.4rem;
}
@media (max-width: 60rem) {
  .editor {
    grid-template: auto auto auto 60dvh auto / minmax(0, 1fr);
    height: auto;
  }
  .inspector {
    grid-row: 5;
    border: 0;
    border-top: 1px solid var(--line);
  }
}
</style>
