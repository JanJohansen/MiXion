<script setup lang="ts">
import Icon from "@mixion/ui/Icon.vue";
import { matchesText } from "@mixion/ui/text";
import { computed, ref } from "vue";
import { useStore } from "../store";
import RefName from "./RefName.vue";

const props = defineProps<{ search?: string }>();
const { hub, links, objects } = useStore();
const problem = ref("");

const sorted = computed(() => {
  const q = props.search?.trim() ?? "";
  return [...links.value.values()]
    .filter((link) => {
      if (!q) return true;
      const fromName = objects.value.get(link.from.split("#", 1)[0]!)?.descriptor.name ?? "";
      const toName = objects.value.get(link.to.split("#", 1)[0]!)?.descriptor.name ?? "";
      return matchesText(q, link.from, link.to, fromName, toName, link.createdBy.client, link.mandate ?? "");
    })
    .sort((a, b) => a.from.localeCompare(b.from));
});

async function unlink(id: string) {
  problem.value = "";
  try {
    await hub.unlink(id);
  } catch (error) {
    problem.value = (error as Error).message;
  }
}
</script>

<template>
  <div class="stage">
    <header class="stage-bar">
      <div class="stage-title">
        <span class="badge-ic"><Icon name="link" /></span>
        <h1>Links</h1>
        <span class="chip">{{ sorted.length }} active</span>
      </div>
    </header>
    <div class="stage-scroll">
      <div class="stage-inner">
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <p v-if="links.size === 0" class="dim">
          There are no links. Open an object, and choose “Link…” at one of its ports.
        </p>
        <p v-else-if="sorted.length === 0" class="dim">No links match the search.</p>
        <div v-else class="panel table-wrap">
          <table>
            <thead>
              <tr>
                <th>Source</th>
                <th>Target</th>
                <th>Flags</th>
                <th>Origin</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="link in sorted" :key="link.id">
                <td><RefName :port-ref="link.from" /></td>
                <td>
                  <span class="arrow" aria-hidden="true">→</span>
                  <RefName :port-ref="link.to" />
                  <p v-if="link.problem" class="problem">{{ link.problem.message }}</p>
                </td>
                <td>
                  <div class="chips">
                    <span v-if="link.exclusive" class="chip accent" title="The input cannot be set by hand">exclusive</span>
                    <span
                      v-if="link.overridden"
                      class="chip warn"
                      title="Somebody has set the input by hand. It follows the link again at its next change."
                    >
                      set by hand
                    </span>
                    <span v-if="!link.exclusive && !link.overridden" class="muted">—</span>
                  </div>
                </td>
                <td class="dim">
                  {{ link.createdBy.client }}
                  <span v-if="link.mandate" class="muted"> · {{ link.mandate }}</span>
                </td>
                <td class="act">
                  <button
                    type="button"
                    class="quiet"
                    :aria-label="`Remove the link from ${link.from} to ${link.to}`"
                    @click="unlink(link.id)"
                  >
                    Remove
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.stage {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.stage-bar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: 2.75rem;
  padding: 0.35rem 1.25rem;
  background: var(--bg-sidebar);
  border-bottom: 1px solid var(--border-subtle);
  flex: none;
}
.stage-title {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}
.badge-ic {
  display: inline-grid;
  place-items: center;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 6px;
  background: var(--accent-subtle);
  color: var(--accent);
  --icon: 1rem;
}
.stage-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 1rem 1.25rem 3rem;
}
.stage-inner {
  max-width: 66rem;
  display: grid;
  gap: 0.85rem;
}
.table-wrap {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.78rem;
}
th {
  text-align: left;
  padding: 0.45rem 0.75rem;
  font-size: 0.68rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border-subtle);
}
td {
  padding: 0.48rem 0.75rem;
  border-top: 1px solid var(--border-subtle);
  vertical-align: middle;
}
tbody tr:hover td {
  background: var(--bg-elevated);
}
.arrow {
  color: var(--accent);
  font-weight: 700;
  margin-right: 0.4rem;
}
.act {
  text-align: right;
  white-space: nowrap;
}
</style>
