<script setup lang="ts">
import { ApprovalGate, useStatus } from "@mixion/sdk/vue";
import { computed, ref } from "vue";
import { groupByDevice, matchesText } from "@mixion/ui/text";
import { route, routeTo, type Section } from "./route";
import { useStore } from "./store";
import DevicesView from "./views/DevicesView.vue";
import LinksView from "./views/LinksView.vue";
import PluginsView from "./views/PluginsView.vue";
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
const tabs = computed<{ section: Section; title: string; count?: number }[]>(() => [
  { section: "object", title: "Objects", count: [...store.objects.value.values()].filter(isVisible).length },
  { section: "offer", title: "Offers", count: store.offers.value.size },
  { section: "type", title: "Types", count: store.types.value.size },
  { section: "link", title: "Links", count: store.links.value.size },
  { section: "plugin", title: "Plugins" },
  ...(store.isAdmin.value
    ? [{ section: "device" as const, title: "Devices", count: Object.keys(store.devices.value).length }]
    : []),
]);

const waitingCount = computed(() => Object.keys(store.requests.value).length);

const groups = computed(() =>
  groupByDevice(
    [...store.objects.value.values()].filter((item) => {
      const { id, name, type, labels } = item.descriptor;
      return isVisible(item) && matchesText(search.value, id, name, type, ...Object.values(labels));
    }),
  ),
);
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
            {{ title }} <small v-if="count !== undefined">{{ count }}</small>
            <span v-if="section === 'device' && waitingCount > 0" class="badge" :title="`${waitingCount} waiting`">
              {{ waitingCount }}
            </span>
          </a>
        </div>
        <input
          v-if="['object', 'type', 'offer'].includes(route.section)"
          v-model="search"
          type="search"
          placeholder="Search"
          aria-label="Search"
        />

        <div class="list">
          <template v-if="route.section === 'object'">
            <section v-for="{ device, items } in groups" :key="device">
              <h2 class="dim">{{ device }}</h2>
              <a
                v-for="{ descriptor } in items"
                :key="descriptor.id"
                :href="routeTo('object', descriptor.id)"
                :class="{ selected: isSelected('object', descriptor.id), offline: !descriptor.online }"
              >
                <span class="dot" :title="descriptor.online ? 'online' : 'offline'" />
                <span class="name">{{ descriptor.name }}</span>
                <small>{{ descriptor.type }}</small>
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
        <PluginsView v-else-if="route.section === 'plugin'" />
        <DevicesView v-else-if="route.section === 'device'" />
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
.badge {
  margin-left: 0.3rem;
  padding: 0 0.45rem;
  border-radius: 1rem;
  background: var(--warn);
  color: var(--panel);
  font-size: 0.78rem;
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
  margin-bottom: 0.9rem;
}
.list h2 {
  padding: 0 0.5rem;
  font-size: 0.78rem;
  font-weight: 600;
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
  flex: 1;
  min-width: 0;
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
