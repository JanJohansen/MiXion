<script setup lang="ts">
// All flows, in folders. A flow or a folder is moved by dragging it, or in its own settings.
import Icon from "@mixion/ui/Icon.vue";
import { computed, nextTick, ref, shallowRef } from "vue";
import type { FlowObject } from "./store";
import { useStore } from "./store";
import { cleanFolder, moveFolder, type Row, rowsOf, type TreeFlow } from "./tree";

const { current } = defineProps<{ current: string | undefined }>();
const emit = defineEmits<{ problem: [text: string] }>();

const { flows, folderOf, statusOf, hasFolders } = useStore();
const all = computed<TreeFlow[]>(() => flows.value.map(({ descriptor: { id, name } }) => ({ id, name, folder: folderOf(id) })));

const CLOSED = "mixion-flow-folders-closed";
const read = (): string[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(CLOSED) ?? "[]");
    return Array.isArray(saved) ? saved.filter((path) => typeof path === "string") : [];
  } catch {
    return [];
  }
};
const closed = shallowRef<ReadonlySet<string>>(new Set(read()));
function toggle(path: string): void {
  const next = new Set(closed.value);
  if (!next.delete(path)) next.add(path);
  closed.value = next;
  localStorage.setItem(CLOSED, JSON.stringify([...next]));
}
const rows = computed(() => rowsOf(all.value, closed.value));
const keyOf = (row: Row) => (row.kind === "folder" ? `folder ${row.path}` : row.id);

async function change(changes: { id: string; folder: string }[]): Promise<void> {
  emit("problem", "");
  const objects = new Map(flows.value.map(({ descriptor, object }) => [descriptor.id, object as unknown as FlowObject]));
  const results = await Promise.allSettled(changes.map(({ id, folder }) => objects.get(id)!.ins.folder.set(folder)));
  const failed = results.find((result) => result.status === "rejected");
  if (failed) emit("problem", `Not everything could be moved: ${(failed.reason as Error).message}`);
}

// --- Dragging ---

const dragged = shallowRef<Row | null>(null);
/** The folder that it would go to. Empty for the top. */
const target = ref<string | null>(null);
const folderAt = (row: Row) => (row.kind === "folder" ? row.path : cleanFolder(folderOf(row.id)));

/** What would change. Nothing if it is there already, or is the folder itself. */
function changesTo(folder: string): { id: string; folder: string }[] {
  const row = dragged.value;
  if (!row) return [];
  if (row.kind === "folder") return moveFolder(all.value, row.path, `${folder}/${row.name}`);
  return cleanFolder(folderOf(row.id)) === folder ? [] : [{ id: row.id, folder }];
}
function start(event: DragEvent, row: Row): void {
  if (!hasFolders.value) return event.preventDefault();
  dragged.value = row;
  event.dataTransfer!.effectAllowed = "move";
  event.dataTransfer!.setData("application/x-mixion-flow", keyOf(row));
}
function over(event: DragEvent, folder: string): void {
  target.value = changesTo(folder).length > 0 ? folder : null;
  if (target.value !== null) event.preventDefault();
}
function drop(): void {
  const changes = target.value === null ? [] : changesTo(target.value);
  end();
  void change(changes);
}
function end(): void {
  dragged.value = null;
  target.value = null;
}

// --- The name of a folder ---

const renamed = ref<string | null>(null);
const nameField = ref<HTMLInputElement[]>([]);
async function rename(path: string): Promise<void> {
  renamed.value = path;
  await nextTick();
  nameField.value[0]?.select();
}
function finish(event: Event): void {
  const path = renamed.value;
  if (path === null) return;
  renamed.value = null;
  // A name with "/" would be several folders.
  const name = (event.target as HTMLInputElement).value.replaceAll("/", " ").trim();
  const above = path.slice(0, path.lastIndexOf("/") + 1);
  if (name) void change(moveFolder(all.value, path, above + name));
}

const STATUS = { stopped: "stopped", starting: "starts", running: "runs", problem: "runs with problems" };
</script>

<template>
  <div class="tree" :class="{ over: target === '' }" @dragover="over($event, '')" @drop.prevent="drop" @dragleave.self="target = null">
    <div
      v-for="row in rows"
      :key="keyOf(row)"
      class="row"
      :class="{ over: target !== null && target !== '' && folderAt(row) === target, gone: dragged && keyOf(dragged) === keyOf(row) }"
      :style="{ '--depth': row.depth }"
      draggable="true"
      @dragstart.stop="start($event, row)"
      @dragend="end"
      @dragover.stop="over($event, folderAt(row))"
    >
      <template v-if="row.kind === 'folder'">
        <input
          v-if="renamed === row.path"
          ref="nameField"
          type="text"
          :value="row.name"
          aria-label="Name of the folder"
          @keydown.enter="finish"
          @keydown.esc="renamed = null"
          @blur="finish"
        />
        <template v-else>
          <button type="button" class="item folder" :aria-expanded="row.isOpen" @click="toggle(row.path)">
            <Icon name="caret-right" class="caret" />
            <Icon :name="row.isOpen ? 'folder-open' : 'folder'" />
            <span>{{ row.name }}</span>
            <small v-if="!row.isOpen">{{ row.count }}</small>
          </button>
          <button type="button" class="edit" :title="`Rename ${row.name}`" :aria-label="`Rename the folder ${row.name}`" @click="rename(row.path)">
            <Icon name="pencil-simple" />
          </button>
        </template>
      </template>
      <a v-else :href="`#/${row.id}`" class="item flow" :class="{ selected: row.id === current }" :aria-current="row.id === current ? 'page' : undefined" draggable="false">
        <Icon name="flow-arrow" class="state" :class="statusOf(row.id)" :title="STATUS[statusOf(row.id) ?? 'stopped']" />
        <span>{{ row.name }}</span>
      </a>
    </div>
  </div>
</template>

<style scoped>
.tree {
  flex: none;
  max-height: 42%;
  padding-bottom: 0.5rem;
  overflow-y: auto;
  border-radius: 0.45rem;
}
.row {
  display: flex;
  align-items: center;
  border-radius: 0.45rem;
}
.over {
  box-shadow: inset 0 0 0 2px var(--accent);
}
.row.over {
  border-radius: 0;
  background: var(--accent-back);
  box-shadow: none;
}
.gone {
  opacity: 0.45;
}
.item {
  display: flex;
  flex: 1;
  gap: 0.5rem;
  align-items: center;
  min-width: 0;
  min-height: 0;
  padding: 0.25rem 0.5rem 0.25rem calc(0.5rem + var(--depth) * 1.1rem);
  border: 0;
  background: none;
  text-align: left;
}
.flow {
  padding-left: calc(0.5rem + var(--depth) * 1.1rem + 0.15rem);
}
.item > span:not(.icon) {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.folder:hover {
  background: var(--back);
}
.item .icon {
  color: var(--dim);
}
.item .caret {
  --icon: 0.75em;
  margin-right: -0.2rem;
  transition: rotate 0.12s;
}
[aria-expanded="true"] .caret {
  rotate: 90deg;
}
.item .state.running {
  color: var(--good);
}
.item .state.problem {
  color: var(--bad);
}
.selected {
  color: var(--accent);
}
input {
  flex: 1;
  min-width: 0;
  margin-left: calc(var(--depth) * 1.1rem);
}
.edit {
  min-height: 0;
  padding: 0.25rem;
  border: 0;
  background: none;
  color: var(--dim);
  opacity: 0;
}
.row:hover .edit,
.edit:focus-visible {
  opacity: 1;
}
@media (hover: none) {
  .edit {
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .caret {
    transition: none;
  }
}
</style>
