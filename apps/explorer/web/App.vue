<script setup lang="ts">
import { ApprovalGate, useStatus } from "@mixion/sdk/vue";
import { groupObjects, isOrder, ORDERS, useOpenGroups } from "@mixion/ui/groups";
import GroupTitle from "@mixion/ui/GroupTitle.vue";
import Icon from "@mixion/ui/Icon.vue";
import { matchesText } from "@mixion/ui/text";
import TypeIcon from "@mixion/ui/TypeIcon.vue";
import Workbench from "@mixion/ui/Workbench.vue";
import { computed, ref, watch } from "vue";
import { route, routeTo, type Section } from "./route";
import { useStore } from "./store";
import LinksView from "./views/LinksView.vue";
import ObjectView from "./views/ObjectView.vue";
import OfferView from "./views/OfferView.vue";
import OverviewView from "./views/OverviewView.vue";
import TypeView from "./views/TypeView.vue";

const store = useStore();
const status = useStatus();
const inFrame = window.parent !== window;
const STATUS_TEXT = {
  online: "Connected",
  waiting: "Not approved",
  connecting: "Connecting…",
  offline: "No connection",
};
const search = ref("");
const onlyOffline = ref(false);
const showInternal = ref(false);

const RECENT_KEY = "mixion-explorer-recent";
function readRecent(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}
const recent = ref<string[]>(readRecent());
watch(
  route,
  ({ section, id }) => {
    if (section !== "object" || !id) return;
    recent.value = [id, ...recent.value.filter((x) => x !== id)].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.value));
  },
  { immediate: true },
);

const isVisible = ({ descriptor }: { descriptor: { internal: boolean } }) =>
  showInternal.value || !descriptor.internal;
const tabs = computed<{ section: Section; title: string; count: number }[]>(() => [
  { section: "object", title: "Objects", count: [...store.objects.value.values()].filter(isVisible).length },
  { section: "offer", title: "Offers", count: store.offers.value.size },
  { section: "type", title: "Types", count: store.types.value.size },
  { section: "link", title: "Links", count: store.links.value.size },
]);

const ORDER = "mixion-explorer-order";
const savedOrder = localStorage.getItem(ORDER);
const order = ref(isOrder(savedOrder) ? savedOrder : "name");
watch(order, (order) => localStorage.setItem(ORDER, order));
const groups = computed(() =>
  groupObjects(
    [...store.objects.value.values()].filter((item) => {
      const { id, name, description, type, lineage, labels, online } = item.descriptor;
      if (!isVisible(item)) return false;
      if (onlyOffline.value && online) return false;
      // With what it extends, so that "ModelProvider" finds Seppia.
      return matchesText(search.value, id, name, description, type, ...lineage, ...Object.values(labels));
    }),
    order.value,
  ),
);
const { shown: shownGroups, isAnyOpen, toggle, toggleAll } = useOpenGroups("mixion-explorer-clients", groups, () => ({
  isSearching: search.value.trim() !== "",
  selected: route.value.section === "object" ? route.value.id : "",
}));
const hasInternal = computed(() =>
  [...store.objects.value.values()].some(({ descriptor }) => descriptor.internal),
);
const types = computed(() =>
  [...store.types.value.values()]
    .filter((type) => matchesText(search.value, type.id, type.description, ...type.tags))
    .sort((a, b) => a.id.localeCompare(b.id)),
);
const offers = computed(() =>
  [...store.offers.value.values()]
    .filter((offer) => matchesText(search.value, offer.label, offer.category, offer.id))
    .sort((a, b) => (a.category + a.label).localeCompare(b.category + b.label)),
);
const isSelected = (section: Section, id: string) =>
  route.value.section === section && route.value.id === id;
</script>

<template>
  <ApprovalGate>
    <Workbench title="Explorer" label="Contents">
      <template #status>
        <a v-if="route.id || route.section === 'link'" :href="routeTo('object')" class="overview-link" title="Explorer overview">
          Overview
        </a>
        <span v-if="!inFrame || status !== 'online'" class="status" :class="status">{{ STATUS_TEXT[status] }}</span>
      </template>
      <template #side>
        <div class="controls">
          <div class="tabs">
            <a
              v-for="{ section, title, count } in tabs"
              :key="section"
              :href="routeTo(section)"
              :aria-current="route.section === section ? 'page' : undefined"
            >
              <span>{{ title }}</span>
              <small class="mono">{{ count }}</small>
            </a>
          </div>
          <div class="search-box">
            <Icon name="magnifying-glass" />
            <input
              v-model="search"
              type="search"
              :placeholder="`Filter ${route.section}s…`"
              aria-label="Search"
            />
            <button v-if="search" type="button" class="clear" aria-label="Clear search" @click="search = ''">
              <Icon name="x" />
            </button>
          </div>
          <div v-if="route.section === 'object'" class="toolbar">
            <select v-model="order" aria-label="Sort by">
              <option v-for="(text, key) in ORDERS" :key="key" :value="key">{{ text }}</option>
            </select>
            <button
              type="button"
              class="filter-chip"
              :aria-pressed="onlyOffline"
              title="Show only offline objects"
              @click="onlyOffline = !onlyOffline"
            >
              Offline
            </button>
            <button
              v-if="hasInternal"
              type="button"
              class="filter-chip"
              :aria-pressed="showInternal"
              title="Show internal objects"
              @click="showInternal = !showInternal"
            >
              Internal
            </button>
            <button
              v-if="search.trim() === ''"
              type="button"
              class="quiet icon-only collapse-btn"
              :title="isAnyOpen ? 'Collapse all' : 'Expand all'"
              :aria-label="isAnyOpen ? 'Collapse all' : 'Expand all'"
              @click="toggleAll"
            >
              <Icon :name="isAnyOpen ? 'arrows-in-line-vertical' : 'arrows-out-line-vertical'" />
            </button>
          </div>
        </div>

        <div class="list">
          <template v-if="route.section === 'object'">
            <section v-for="{ title, items, isOpen } in shownGroups" :key="title">
              <GroupTitle
                :title
                :count="items.length"
                :is-open
                :disabled="search.trim() !== ''"
                @toggle="toggle(title, $event)"
              />
              <a
                v-for="{ descriptor } in isOpen ? items : []"
                :key="descriptor.id"
                :href="routeTo('object', descriptor.id)"
                :class="{ selected: isSelected('object', descriptor.id), offline: !descriptor.online }"
                :title="`${descriptor.name} (${descriptor.id}) · ${descriptor.type}`"
              >
                <TypeIcon :type="store.types.value.get(descriptor.type)" :category="store.categories.value.get(descriptor.type)" />
                <span class="name">{{ descriptor.name }}</span>
                <span v-if="!descriptor.online" class="dot off" title="offline" />
                <small v-else-if="order === 'byType'" class="mono">{{ descriptor.id.split("/", 1)[0] }}</small>
                <small v-else class="mono">{{ descriptor.type }}</small>
              </a>
            </section>
            <p v-if="groups.length === 0" class="muted empty">
              {{ search || onlyOffline ? "Nothing matches the filter." : "Nobody shares anything yet." }}
            </p>
          </template>

          <template v-else-if="route.section === 'type'">
            <a
              v-for="type in types"
              :key="type.id"
              :href="routeTo('type', type.id)"
              :class="{ selected: isSelected('type', type.id) }"
              :title="type.id"
            >
              <TypeIcon :type :category="store.categories.value.get(type.id)" />
              <span class="name">{{ type.name }}</span>
              <small class="mono">v{{ type.version }}</small>
            </a>
          </template>

          <template v-else-if="route.section === 'offer'">
            <a
              v-for="offer in offers"
              :key="offer.id"
              :href="routeTo('offer', offer.id)"
              :class="{ selected: isSelected('offer', offer.id) }"
              :title="`${offer.label} (${offer.type})`"
            >
              <TypeIcon :type="store.types.value.get(offer.type)" :category="offer.category" />
              <span class="name">{{ offer.label }}</span>
              <small class="mono">{{ offer.category }}</small>
            </a>
            <p v-if="offers.length === 0" class="muted empty">Nobody offers to create objects.</p>
          </template>

          <p v-else class="muted empty">
            Showing active links in the table. Use the search box above to filter by object, port, or origin.
          </p>
        </div>
      </template>

      <LinksView v-if="route.section === 'link'" :search />
      <OverviewView v-else-if="!route.id" :recent :show-internal />
      <ObjectView v-else-if="route.section === 'object'" :id="route.id" :key="route.id" />
      <TypeView v-else-if="route.section === 'type'" :id="route.id" />
      <OfferView v-else :id="route.id" :key="`offer ${route.id}`" />
    </Workbench>
  </ApprovalGate>
</template>

<style scoped>
.overview-link {
  padding: 0.1rem 0.4rem;
  border-radius: var(--radius-sm);
  font-size: 0.72rem;
  color: var(--text-secondary);
}
.overview-link:hover {
  background: var(--bg-elevated);
  color: var(--text-primary);
  text-decoration: none;
}
.status {
  font-size: 0.72rem;
  color: var(--warn);
}
.status.online {
  color: var(--good);
}
.controls {
  display: grid;
  gap: 0.4rem;
  padding-bottom: 0.45rem;
  border-bottom: 1px solid var(--border-subtle);
  flex: none;
}
.tabs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 2px;
  padding: 2px;
  border-radius: var(--radius-md);
  background: var(--bg-canvas);
  border: 1px solid var(--border-subtle);
}
.tabs a {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 0.18rem 0.1rem;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 0.69rem;
  font-weight: 500;
  line-height: 1.2;
  text-decoration: none;
}
.tabs a:hover {
  color: var(--text-primary);
  text-decoration: none;
}
.tabs a small {
  font-size: 0.63rem;
  color: var(--text-muted);
}
.tabs a[aria-current] {
  background: var(--bg-elevated);
  color: var(--text-primary);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}
.tabs a[aria-current] small {
  color: var(--accent);
}
.toolbar {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}
.toolbar select {
  flex: 1;
  min-width: 0;
  height: 1.55rem;
  padding: 0 0.35rem;
  font-size: 0.72rem;
}
.filter-chip {
  height: 1.55rem;
  min-height: 0;
  padding: 0 0.4rem;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-muted);
  font-size: 0.7rem;
  font-weight: 500;
}
.filter-chip:hover {
  color: var(--text-primary);
  background: var(--bg-elevated);
}
.filter-chip[aria-pressed="true"] {
  background: var(--accent-subtle);
  border-color: var(--accent-border);
  color: var(--accent);
}
.collapse-btn {
  width: 1.55rem;
  height: 1.55rem;
  --icon: 0.85rem;
}
.list section {
  margin-bottom: 0.15rem;
}
.list a {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  height: 1.68rem;
  padding: 0 0.45rem 0 0.85rem;
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font-size: 0.78rem;
  text-decoration: none;
}
.list > a {
  padding-left: 0.45rem;
}
.list a:hover {
  background: var(--bg-elevated);
  text-decoration: none;
}
.list a.selected {
  background: var(--accent-subtle);
}
.list a.selected > small {
  color: var(--accent);
}
.name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.list a > small {
  max-width: 44%;
  color: var(--text-muted);
  font-size: 0.66rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.offline {
  opacity: 0.6;
}
.offline .type-icon {
  filter: grayscale(1);
}
.off {
  color: var(--warn);
}
.empty {
  padding: 0.65rem 0.5rem;
  font-size: 0.75rem;
}
</style>
