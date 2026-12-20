<script setup lang="ts">
// The dashboards, the groups with scenes, and the dashboard that is shown (DESIGN 14.16).
import type { Json } from "@mixion/core";
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { ApprovalGate, useHub, useStatus, useValue } from "@mixion/sdk/vue";
import { isDashboardAlone, setAloneIn } from "@mixion/ui/frame";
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
/** There is a side bar only where something can be made or changed. */
const hasSide = computed(
  () => isEditing.value || (dashboards.value.length === 0 && objects.value.size > 0 && (canCreate.value || (maker.value !== undefined && canEditGroups.value))),
);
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

// --- Only the dashboard, without the page around it ---

const isFramed = window.parent !== window;
const isAlone = computed(() => isFramed && isDashboardAlone.value);
if (isFramed) {
  watch(isAlone, (isAlone) => setAloneIn(window.parent, isAlone), { immediate: true });
  // Nobody must be left without the icons if this page goes away.
  const leave = () => setAloneIn(window.parent, false);
  window.addEventListener("pagehide", leave);
  onScopeDispose(() => window.removeEventListener("pagehide", leave));
}
/** The chosen one can be outside a narrow page. */
const tabs = ref<HTMLElement>();
watch([tabs, currentId, () => dashboards.value.length], async () => {
  await nextTick();
  tabs.value?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
});

const opened = shallowRef<{ group?: { object: Group; name: string } } | null>(null);
</script>

<template>
  <ApprovalGate>
    <Workbench title="Dashboards" label="Dashboards and scenes" :has-side="hasSide">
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
            @click="isEditing && (editing = descriptor.id)"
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
        <header>
          <template v-if="isEditing && current && content">
            <input type="text" class="name" :value="current.descriptor.name" aria-label="Name" @change="rename" />
            <button type="button" aria-label="Add a tile" @click="form = {}"><Icon name="plus" /><span>Add a tile</span></button>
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
          <template v-else>
            <nav ref="tabs" aria-label="Dashboards">
              <a
                v-for="{ descriptor } in dashboards"
                :key="descriptor.id"
                :href="`#/${descriptor.id}`"
                :aria-current="descriptor.id === currentId ? 'page' : undefined"
              >
                {{ descriptor.name }}
              </a>
            </nav>
            <span v-if="status !== 'online'" class="connection warn" role="status">No connection</span>
            <span v-else-if="isAlone || !isFramed" class="connection good" role="img" aria-label="Connected" title="Connected" />
            <button
              v-if="canEdit && current && content"
              type="button"
              class="round plain"
              aria-label="Edit"
              title="Edit"
              :disabled="!current.descriptor.online"
              @click="editing = currentId!"
            >
              <Icon name="pencil-simple" />
            </button>
            <button
              v-if="isFramed"
              type="button"
              class="round plain"
              :class="{ alone: !isAlone }"
              :aria-label="isAlone ? 'Show the apps' : 'Only the dashboard'"
              :title="isAlone ? 'Show the apps' : 'Only the dashboard'"
              @click="isDashboardAlone = !isDashboardAlone"
            >
              <Icon :name="isAlone ? 'arrows-in-simple' : 'arrows-out-simple'" />
            </button>
          </template>
        </header>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <template v-if="current && content">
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
  gap: 0.75rem;
  align-content: start;
  min-height: 100%;
  padding: 0 1.25rem 1.5rem;
  container: dashboard / inline-size;
}
header {
  position: sticky;
  top: 0;
  z-index: 3;
  display: flex;
  gap: 0.5rem;
  align-items: center;
  height: 3.75rem;
  margin: 0 -1.25rem -0.25rem;
  padding: 0 1.25rem;
  background: var(--bg-canvas);
}
header nav {
  display: flex;
  flex: 1;
  min-width: 0;
  margin-left: -0.9rem;
  overflow: auto hidden;
  scrollbar-width: none;
}
header nav a {
  display: flex;
  flex: none;
  align-items: center;
  height: 3rem;
  padding: 0 0.9rem;
  border-radius: 0.85rem;
  color: var(--dim);
  font-size: 1.12rem;
  font-weight: 500;
}
header nav a:hover {
  text-decoration: none;
}
header nav a:active {
  background: var(--track);
}
header nav a:focus-visible {
  outline-offset: -2px;
}
header nav a[aria-current] {
  color: var(--text);
  font-size: 1.35rem;
  font-weight: 650;
  letter-spacing: -0.015em;
}
.connection {
  flex: none;
  font-size: 0.95rem;
}
.connection.good {
  width: 0.6rem;
  height: 0.6rem;
  margin: 0 0.4rem;
  border-radius: 50%;
  background: var(--good);
}
.connection.warn {
  color: var(--warn);
}
header > button:not(.round),
header > select,
.name {
  flex: none;
  min-height: 2.75rem;
  padding: 0 0.9rem;
  border-radius: 0.75rem;
  --icon: 1.25rem;
}
.name {
  flex: 1;
  width: 6rem;
  min-width: 5rem;
  font-size: 1.12rem;
  font-weight: 600;
}
/* Such as a phone. Nobody needs more room there, but it must be possible to come back. */
@container dashboard (width < 480px) {
  .alone {
    display: none !important;
  }
}
@container dashboard (width < 700px) {
  header > button > span:not(.icon) {
    display: none;
  }
  header > select {
    width: 6.5rem;
    padding: 0 0.4rem;
  }
  header > button:not(.round, .main) {
    padding: 0 0.7rem;
  }
}
</style>
