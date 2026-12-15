<script setup lang="ts">
// The history of all recorded ports, and the rules that tell what to record.
import { ApprovalGate, useStatus } from "@mixion/sdk/vue";
import HistoryView from "@mixion/ui/HistoryView.vue";
import { useLists } from "@mixion/ui/lists";
import { useRecorder } from "@mixion/ui/recorder";
import RecordForm from "@mixion/ui/RecordForm.vue";
import { computed, ref } from "vue";
import { recordedPorts } from "./logic";
import RulesView from "./RulesView.vue";

const { objects, types, urlOf } = useLists();
const { isOnline, size, ports } = useRecorder();
const status = useStatus();

/** The chosen port is a part of the address, so it can be bookmarked: #plugin-ha/hall#outs.on */
const readAddress = () => {
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return "";
  }
};
const chosen = ref(readAddress());
window.addEventListener("hashchange", () => (chosen.value = readAddress()));

const search = ref("");
const typeOf = (id: string) => types.value.get(id);
const all = computed(() => recordedPorts(objects.value.values(), typeOf, ""));
const found = computed(() => recordedPorts(objects.value.values(), typeOf, search.value));
const current = computed(() => all.value.find(({ ref }) => ref === chosen.value));
</script>

<template>
  <ApprovalGate>
    <div class="app">
      <nav class="side" aria-label="Contents">
        <header>
          <h1>Recorder</h1>
          <span v-if="status !== 'online'" class="warn">No connection</span>
          <span v-else-if="!isOnline" class="warn">Not running</span>
        </header>
        <p class="dim small">
          {{ ports === 1 ? "1 port is" : `${ports ?? 0} ports are` }} being recorded. The history takes {{ size ?? 0 }} MB.
        </p>
        <a href="#" class="item" :class="{ selected: !chosen }">Rules</a>
        <input v-model="search" type="search" placeholder="Search" aria-label="Search" />
        <div class="list">
          <a
            v-for="{ ref: id, item, port } in found"
            :key="id"
            :href="`#${encodeURIComponent(id)}`"
            class="item"
            :class="{ selected: id === chosen, offline: !item.descriptor.online }"
          >
            <span>{{ item.descriptor.name }}</span>
            <small>{{ port }}{{ item.descriptor.online ? "" : ", offline" }}</small>
          </a>
          <p v-if="found.length === 0" class="dim small item">
            {{ search ? "Nothing matches the search." : "There is no history yet." }}
          </p>
        </div>
      </nav>

      <main>
        <RulesView v-if="!chosen" />
        <p v-else-if="!current" class="dim">There is no history for <code>{{ chosen }}</code>.</p>
        <article v-else :key="current.ref" class="view">
          <header>
            <div>
              <h1>{{ current.item.descriptor.name }}</h1>
              <code class="dim">{{ current.port }}</code>
            </div>
            <a :href="urlOf?.(current.item.descriptor.id)">Show in Explorer</a>
          </header>
          <div class="panel graph">
            <HistoryView :object="current.item.object" :port="current.port" :type="current.portType" />
          </div>
          <RecordForm :descriptor="current.item.descriptor" :port="current.port" :type="current.portType" />
        </article>
      </main>
    </div>
  </ApprovalGate>
</template>

<style scoped>
.app {
  display: grid;
  grid-template-columns: 20rem minmax(0, 1fr);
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
  gap: 1rem;
}
.side h1 {
  font-size: 1.2rem;
}
.warn {
  color: var(--warn);
  font-size: 0.85rem;
}
.small,
small {
  font-size: 0.85rem;
}
small {
  color: var(--dim);
}
.list {
  overflow-y: auto;
  min-height: 0;
  margin: 0 -0.5rem;
}
.item {
  display: grid;
  padding: 0.35rem 0.5rem;
  border-radius: 0.45rem;
  color: inherit;
  overflow-wrap: anywhere;
}
a.item:hover {
  background: var(--back);
  text-decoration: none;
}
a.item.selected {
  background: var(--accent-back);
}
.offline span {
  color: var(--dim);
}
main {
  overflow-y: auto;
  padding: 1.5rem 2rem 4rem;
}
main > * {
  max-width: 62rem;
}
.graph {
  padding: 1rem;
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
