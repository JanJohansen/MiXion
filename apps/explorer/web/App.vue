<script setup lang="ts">
import { ApprovalGate, useStatus } from "@mixion/sdk/vue";
import { computed, ref, watch } from "vue";
import { groupObjects, isOrder, ORDERS, useOpenGroups } from "@mixion/ui/groups";
import GroupTitle from "@mixion/ui/GroupTitle.vue";
import { matchesText } from "@mixion/ui/text";
import { route, routeTo, type Section } from "./route";
import { useStore } from "./store";
import LinksView from "./views/LinksView.vue";
import ObjectView from "./views/ObjectView.vue";
import OfferView from "./views/OfferView.vue";
import TypeView from "./views/TypeView.vue";

const store = useStore();
const status = useStatus();
const STATUS_TEXT = {
  online: "Connected",
  waiting: "Not approved",
  connecting: "Connecting…",
  offline: "No connection",
};
const search = ref("");
const showInternal = ref(false);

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
      const { id, name, type, lineage, labels } = item.descriptor;
      // With what it extends, so that "ModelProvider" finds Seppia.
      return isVisible(item) && matchesText(search.value, id, name, type, ...lineage, ...Object.values(labels));
    }),
    order.value,
  ),
);
const { shown: shownGroups, isAnyOpen, toggle, toggleAll } = useOpenGroups("mixion-explorer-devices", groups, () => ({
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
    <div class="app">
      <nav class="side" aria-label="Contents">
        <header>
          <h1>Explorer</h1>
          <span class="status" :class="status">{{ STATUS_TEXT[status] }}</span>
        </header>
        <div class="tabs">
          <a
            v-for="{ section, title, count } in tabs"
            :key="section"
            :href="routeTo(section)"
            :aria-current="route.section === section ? 'page' : undefined"
          >
            {{ title }} <small>{{ count }}</small>
          </a>
        </div>
        <input
          v-if="route.section !== 'link'"
          v-model="search"
          type="search"
          placeholder="Search"
          aria-label="Search"
        />

        <div class="list">
          <template v-if="route.section === 'object'">
            <div class="dim order">
              <label>
                Sort by
                <select v-model="order">
                  <option v-for="(text, key) in ORDERS" :key="key" :value="key">{{ text }}</option>
                </select>
              </label>
              <button v-if="search.trim() === ''" type="button" class="quiet" @click="toggleAll">
                {{ isAnyOpen ? "Collapse all" : "Expand all" }}
              </button>
            </div>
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
              >
                <span class="dot" :title="descriptor.online ? 'online' : 'offline'" />
                <span class="name">{{ descriptor.name }}</span>
                <small v-if="order === 'byType'" :title="descriptor.id">{{ descriptor.id.split("/", 1)[0] }}</small>
                <small v-else :title="descriptor.type">{{ descriptor.type }}</small>
              </a>
            </section>
            <p v-if="groups.length === 0" class="dim empty">
              {{ search ? "Nothing matches the search." : "Nobody shares anything yet." }}
            </p>
            <label v-if="hasInternal" class="dim internal">
              <input v-model="showInternal" type="checkbox" /> Show internal objects
            </label>
          </template>

          <template v-else-if="route.section === 'type'">
            <a
              v-for="type in types"
              :key="type.id"
              :href="routeTo('type', type.id)"
              :class="{ selected: isSelected('type', type.id) }"
            >
              <span class="name">{{ type.name }}</span> <small>version {{ type.version }}</small>
            </a>
          </template>

          <template v-else-if="route.section === 'offer'">
            <a
              v-for="offer in offers"
              :key="offer.id"
              :href="routeTo('offer', offer.id)"
              :class="{ selected: isSelected('offer', offer.id) }"
            >
              <span class="name">{{ offer.label }}</span> <small>{{ offer.category }}</small>
            </a>
            <p v-if="offers.length === 0" class="dim empty">Nobody offers to create objects.</p>
          </template>
        </div>
      </nav>

      <main>
        <LinksView v-if="route.section === 'link'" />
        <p v-else-if="!route.id" class="dim empty">Choose something from the list.</p>
        <ObjectView v-else-if="route.section === 'object'" :id="route.id" :key="route.id" />
        <TypeView v-else-if="route.section === 'type'" :id="route.id" />
        <OfferView v-else :id="route.id" :key="`offer ${route.id}`" />
      </main>
    </div>
  </ApprovalGate>
</template>

<style scoped>
.app {
  display: grid;
  grid-template-columns: 21rem minmax(0, 1fr);
  height: 100vh;
}
.side {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-height: 0;
  padding: 1rem;
  border-right: 1px solid var(--line);
  background: var(--panel);
}
header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.side h1 {
  font-size: 1.2rem;
}
.status {
  font-size: 0.85rem;
  color: var(--warn);
}
.status.online {
  color: var(--good);
}
.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem;
}
.tabs a {
  flex: 1;
  padding: 0.3rem 0.4rem;
  text-align: center;
  white-space: nowrap;
  border-radius: 0.45rem;
  color: inherit;
}
.tabs a[aria-current] {
  background: var(--accent-back);
  color: var(--accent);
}
small {
  color: var(--dim);
  font-size: 0.8rem;
}
.list {
  overflow-y: auto;
  min-height: 0;
  margin: 0 -0.5rem;
}
.list section {
  margin-bottom: 0.4rem;
}
.list a {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  padding: 0.35rem 0.5rem;
  border-radius: 0.45rem;
  color: inherit;
  text-decoration: none;
}
.list a:hover {
  background: var(--back);
}
.list a.selected {
  background: var(--accent-back);
}
.name {
  /* All of it, since names often differ only at the end: "Button (1)" and "Button (2)". */
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.list a > small {
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--good);
  align-self: center;
}
.offline .dot {
  background: transparent;
  box-shadow: inset 0 0 0 1.5px var(--dim);
}
.offline .name {
  color: var(--dim);
}
.empty {
  padding: 0.5rem;
}
.order,
.order label {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}
.order {
  padding: 0 0 0.4rem 0.5rem;
  font-size: 0.85rem;
  white-space: nowrap;
}
.order label {
  flex: 1;
  min-width: 0;
}
.order button {
  padding: 0.15rem 0.4rem;
}
.order select {
  flex: 1;
  min-width: 0;
  padding-block: 0.15rem;
  color: var(--text);
}
.internal {
  display: block;
  padding: 0.5rem;
  font-size: 0.85rem;
}
main {
  overflow-y: auto;
  padding: 1.5rem 2rem 4rem;
}
main > * {
  max-width: 62rem;
}
@media (max-width: 50rem) {
  .app {
    grid-template-columns: minmax(0, 1fr);
    height: auto;
  }
  .side {
    border-right: 0;
    border-bottom: 1px solid var(--line);
  }
  .list {
    max-height: 40vh;
  }
  main {
    padding: 1rem;
  }
}
</style>
