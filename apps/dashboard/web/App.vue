<script setup lang="ts">
// The dashboards, the groups with scenes, and the dashboard that is shown (DESIGN 14.16).
import type { Json } from "@mixion/core";
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { ApprovalGate, useHub, useStatus, useValue } from "@mixion/sdk/vue";
import Icon from "@mixion/ui/Icon.vue";
import { useLists } from "@mixion/ui/lists";
import Workbench from "@mixion/ui/Workbench.vue";
import { computed, nextTick, onScopeDispose, ref, shallowRef, useTemplateRef, watch } from "vue";
import type { Content } from "../shared/tiles";
import Board from "./Board.vue";
import GroupDialog from "./GroupDialog.vue";
import { useMayEdit } from "./may-edit";
import TileDialog from "./TileDialog.vue";

type Dashboard = RemoteObject<DefinitionOf<"Dashboard@1">>;
type Maker = RemoteObject<DefinitionOf<"ScenesMaker@1">>;
type Group = RemoteObject<DefinitionOf<"Scenes@1">>;

const hub = useHub();
const status = useStatus();
const { objects, offers } = useLists();
const ofType = (type: string) =>
  computed(() =>
    [...objects.value.values()]
      .filter(({ descriptor }) => descriptor.lineage.includes(type))
      .sort((a, b) => a.descriptor.name.localeCompare(b.descriptor.name)),
  );
const dashboards = ofType("Dashboard@1");
const groups = ofType("Scenes@1");
const makers = ofType("ScenesMaker@1");
const maker = computed(
  () => makers.value.find(({ descriptor }) => descriptor.online)?.object as unknown as Maker | undefined,
);

// The one that is shown is a part of the address, so that a tablet can open it.
const readAddress = () => decodeURIComponent(location.hash.replace(/^#\/?/, ""));
const chosen = ref(readAddress());
const onAddress = () => (chosen.value = readAddress());
window.addEventListener("hashchange", onAddress);
onScopeDispose(() => window.removeEventListener("hashchange", onAddress));
const current = computed(() =>
  chosen.value ? dashboards.value.find(({ descriptor }) => descriptor.id === chosen.value) : dashboards.value[0],
);
const currentId = computed(() => current.value?.descriptor.id);
const dashboard = computed(() => current.value?.object as unknown as Dashboard | undefined);
const { value } = useValue(() => dashboard.value?.ins.content);
const content = computed(() => value.value as Content | null | undefined);
const isEmpty = computed(() => Object.keys(content.value?.tiles ?? {}).length === 0);

/** Others can use the dashboard, and choose a scene in a tile. */
const canEdit = useMayEdit(() => current.value?.descriptor.lineage);
const canEditGroups = useMayEdit(() => maker.value?.descriptor.lineage);

const problem = ref("");
async function attempt(action: () => Promise<unknown>) {
  problem.value = "";
  await action().catch((error: Error) => (problem.value = error.message));
}

const canCreate = computed(() => [...offers.value.values()].some(({ type }) => type === "Dashboard@1"));
const isNaming = ref(false);
const name = ref("");
const nameField = ref<HTMLInputElement>();
async function startNaming() {
  isNaming.value = true;
  await nextTick();
  nameField.value?.focus();
}
/** The dashboard that is being changed. Another one is only shown, also when it is opened meanwhile. */
const editing = ref("");
const isEditing = computed(() => currentId.value !== undefined && editing.value === currentId.value);
const board = useTemplateRef("board");
/** For the dialog: the tile that is changed, or a new one. */
const form = shallowRef<{ tile?: string } | null>(null);
watch(isEditing, () => (form.value = null));
const create = () =>
  attempt(async () => {
    const { id } = await hub.create("Dashboard@1", { name: name.value.trim() });
    isNaming.value = false;
    name.value = "";
    editing.value = id;
    location.hash = `/${id}`;
  });

const patch = (change: Record<string, Json>) => dashboard.value!.ins.content.patch(change as never);
const change = (given: Record<string, Json>) => void attempt(() => patch(given));
const rename = (event: Event) =>
  attempt(async () => {
    const wanted = (event.target as HTMLInputElement).value.trim();
    if (wanted) await dashboard.value!.calls.rename({ name: wanted });
  });
const remove = () =>
  attempt(async () => {
    if (!confirm(`Remove “${current.value!.descriptor.name}”? This cannot be undone.`)) return;
    await current.value!.object.remove();
    location.hash = "";
  });

const opened = shallowRef<{ group?: { object: Group; name: string } } | null>(null);
</script>

<template>
  <ApprovalGate>
    <Workbench title="Dashboards" label="Dashboards and scenes">
      <template #status>
        <span v-if="status !== 'online'" class="warn">No connection</span>
      </template>
      <template #side>
        <form v-if="isNaming" @submit.prevent="create" @keydown.esc="isNaming = false">
          <input
            ref="nameField"
            v-model="name"
            type="text"
            placeholder="Name of the dashboard"
            aria-label="Name of the dashboard"
          />
          <button type="submit" class="main" :disabled="!name.trim()">Create</button>
        </form>
        <button v-else type="button" :disabled="!canCreate" @click="startNaming">
          <Icon name="plus" />New dashboard
        </button>
        <div class="list">
          <a
            v-for="{ descriptor } in dashboards"
            :key="descriptor.id"
            :href="`#/${descriptor.id}`"
            class="item"
            :class="{ selected: descriptor.id === currentId }"
            :aria-current="descriptor.id === currentId ? 'page' : undefined"
          >
            {{ descriptor.name }}
          </a>
        </div>
        <section v-if="maker && canEditGroups">
          <h2>Groups with scenes</h2>
          <button
            v-for="{ object, descriptor } in groups"
            :key="descriptor.id"
            type="button"
            class="group"
            @click="opened = { group: { object: object as unknown as Group, name: descriptor.name } }"
          >
            <Icon name="palette" />{{ descriptor.name }}
          </button>
          <button type="button" class="group new" @click="opened = {}"><Icon name="plus" />New group</button>
        </section>
      </template>

      <div class="dashboard">
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <template v-if="current && content">
          <header>
            <input
              v-if="isEditing"
              type="text"
              class="name"
              :value="current.descriptor.name"
              aria-label="Name"
              @change="rename"
            />
            <h1 v-else class="name">{{ current.descriptor.name }}</h1>
            <template v-if="isEditing">
              <button type="button" @click="form = {}"><Icon name="plus" />Add a tile</button>
              <select
                :value="content.look ?? 'grid'"
                aria-label="Layout"
                @change="board!.choose(($event.target as HTMLSelectElement).value)"
              >
                <option value="grid">In a grid</option>
                <option value="free">Placed freely</option>
              </select>
              <button type="button" aria-label="Remove this dashboard" title="Remove this dashboard" @click="remove">
                <Icon name="trash" />
              </button>
              <button type="button" class="main" @click="editing = ''">Done</button>
            </template>
            <button v-else-if="canEdit" type="button" :disabled="!current.descriptor.online" @click="editing = currentId!">
              <Icon name="pencil-simple" />Edit
            </button>
          </header>
          <p v-if="isEmpty" class="dim">
            {{ isEditing ? "Add the first tile." : canEdit ? "There are no tiles yet. Choose Edit to add some." : "There are no tiles yet." }}
          </p>
          <Board ref="board" :key="currentId" :dashboard="current" :content :is-editing @change="change" @open="form = { tile: $event }" />
        </template>
        <p v-else-if="chosen && !current" class="dim">
          There is no dashboard with this address, or you may not see it.
        </p>
        <p v-else-if="!current" class="dim">There are no dashboards yet. Make one with “New dashboard”, or ask an agent in Chat.</p>
      </div>

      <TileDialog v-if="form && content" :content :tile="form.tile" :save="patch" @close="form = null" />
      <GroupDialog v-if="opened && maker" :maker :group="opened.group" @close="opened = null" />
    </Workbench>
  </ApprovalGate>
</template>

<style scoped>
form {
  display: flex;
  gap: 0.4rem;
}
form input {
  flex: 1;
  min-width: 0;
}
section {
  display: grid;
  gap: 0.15rem;
}
h2 {
  padding: 0 0.5rem 0.2rem;
  color: var(--dim);
  font-size: 0.85rem;
}
.group {
  border-color: transparent;
  background: none;
  justify-content: start;
}
.new {
  color: var(--accent);
}
.dashboard {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
  align-content: start;
  padding: 1rem 1.2rem 3rem;
  /* Keep touch-friendly sizing for room tablets independent of workbench IDE density (DESIGN 14.18). */
  font-size: 0.95rem;
  line-height: 1.5;
}
.dashboard :deep(button.switch) {
  width: 2.6rem;
  height: 1.5rem;
}
.dashboard :deep(button.switch)::after {
  left: 0.2rem;
  width: 1rem;
  height: 1rem;
}
.dashboard :deep(button.switch[aria-checked="true"])::after {
  transform: translate(1.1rem, -50%);
}
header button {
  min-height: 2.15rem;
}
header {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}
.name {
  flex: 1;
  min-width: 8rem;
  font-size: 1.3rem;
  font-weight: 600;
}
</style>
