<script setup lang="ts">
// The history of all recorded ports, and the rules that tell what to record.
import { ApprovalGate, useStatus } from "@mixion/sdk/vue";
import HistoryView from "@mixion/ui/HistoryView.vue";
import Icon from "@mixion/ui/Icon.vue";
import { useLists } from "@mixion/ui/lists";
import { useRecorder } from "@mixion/ui/recorder";
import RecordForm from "@mixion/ui/RecordForm.vue";
import { computed, ref } from "vue";
import { recordedPorts } from "./logic";
import RulesView from "./RulesView.vue";
import Workbench from "@mixion/ui/Workbench.vue";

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
    <Workbench title="Recorder" label="Contents" is-page>
      <template #status>
        <span v-if="status !== 'online'" class="warn">No connection</span>
        <span v-else-if="!isOnline" class="warn">Not running</span>
      </template>
      <template #side>
        <p class="dim small">
          {{ ports === 1 ? "1 port is" : `${ports ?? 0} ports are` }} being recorded. The history takes {{ size ?? 0 }} MB.
        </p>
        <a href="#" class="item" :class="{ selected: !chosen }">Rules</a>
        <div class="search-box">
          <Icon name="magnifying-glass" />
          <input v-model="search" type="search" placeholder="Search" aria-label="Search" />
          <button v-if="search" type="button" class="clear" aria-label="Clear search" @click="search = ''">
            <Icon name="x" />
          </button>
        </div>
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
      </template>

      <RulesView v-if="!chosen" />
      <p v-else-if="!current" class="dim">There is no history for <code>{{ chosen }}</code>.</p>
      <article v-else :key="current.ref" class="view">
        <header>
          <div class="title-row">
            <h1>{{ current.item.descriptor.name }}</h1>
            <code class="code-pill">{{ current.port }}</code>
          </div>
          <a :href="urlOf?.(current.item.descriptor.id)">Show in Explorer</a>
        </header>
        <div class="panel graph">
          <HistoryView :object="current.item.object" :port="current.port" :type="current.portType" />
        </div>
        <RecordForm :descriptor="current.item.descriptor" :port="current.port" :type="current.portType" />
      </article>
    </Workbench>
  </ApprovalGate>
</template>

<style scoped>
header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  padding-bottom: 0.6rem;
  border-bottom: 1px solid var(--border-subtle);
}
.title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
.small,
small {
  font-size: 0.74rem;
}
small {
  color: var(--dim);
}
.item {
  overflow-wrap: anywhere;
}
.offline span {
  color: var(--dim);
}
.graph {
  padding: 1rem;
}
</style>
