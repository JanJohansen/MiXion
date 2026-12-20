<script setup lang="ts">
// Explorer landing overview when no specific object is chosen (DESIGN 14.18).
import Icon from "@mixion/ui/Icon.vue";
import TypeIcon from "@mixion/ui/TypeIcon.vue";
import { computed } from "vue";
import { routeTo } from "../route";
import { useStore } from "../store";

const props = defineProps<{ recent: string[]; showInternal: boolean }>();
const { objects, types, offers, links, categories } = useStore();

const visible = computed(() =>
  [...objects.value.values()].filter(({ descriptor }) => props.showInternal || !descriptor.internal),
);
const onlineCount = computed(() => visible.value.filter(({ descriptor }) => descriptor.online).length);
const offlineItems = computed(() => visible.value.filter(({ descriptor }) => !descriptor.online));
const recentItems = computed(() =>
  props.recent
    .map((id) => objects.value.get(id))
    .filter((item): item is NonNullable<typeof item> => item !== undefined),
);
</script>

<template>
  <div class="stage">
    <header class="stage-bar">
      <div class="stage-title">
        <span class="badge-ic"><Icon name="magnifying-glass" /></span>
        <h1>Explorer Overview</h1>
      </div>
    </header>
    <div class="stage-scroll">
      <div class="stage-inner">
        <div class="stat-grid">
          <div class="stat-card">
            <small>Online objects</small>
            <strong>{{ onlineCount }}</strong>
          </div>
          <div class="stat-card">
            <small>Offline</small>
            <strong :class="{ warn: offlineItems.length > 0 }">{{ offlineItems.length }}</strong>
          </div>
          <a :href="routeTo('link')" class="stat-card link-card">
            <small>Active links</small>
            <strong>{{ links.size }}</strong>
          </a>
          <div class="stat-card">
            <small>Types</small>
            <strong>{{ types.size }}</strong>
          </div>
          <div class="stat-card">
            <small>Offers</small>
            <strong>{{ offers.size }}</strong>
          </div>
        </div>

        <section v-if="recentItems.length > 0" class="sec">
          <h2 class="sec-heading">Recently inspected</h2>
          <div class="panel">
            <a
              v-for="{ descriptor } in recentItems"
              :key="descriptor.id"
              :href="routeTo('object', descriptor.id)"
              class="obj-row"
            >
              <TypeIcon :type="types.get(descriptor.type)" :category="categories.get(descriptor.type)" />
              <div class="obj-main">
                <span class="obj-title">
                  <strong>{{ descriptor.name }}</strong>
                  <code class="code-pill">{{ descriptor.id }}</code>
                </span>
                <small class="muted">{{ descriptor.type }}</small>
              </div>
              <span class="chip" :class="descriptor.online ? 'good' : 'warn'">
                <i class="dot" />{{ descriptor.online ? "Online" : "Offline" }}
              </span>
            </a>
          </div>
        </section>

        <section v-if="offlineItems.length > 0" class="sec">
          <h2 class="sec-heading">Offline objects ({{ offlineItems.length }})</h2>
          <div class="panel">
            <a
              v-for="{ descriptor } in offlineItems.slice(0, 12)"
              :key="descriptor.id"
              :href="routeTo('object', descriptor.id)"
              class="obj-row"
            >
              <TypeIcon :type="types.get(descriptor.type)" :category="categories.get(descriptor.type)" />
              <div class="obj-main">
                <span class="obj-title">
                  <strong>{{ descriptor.name }}</strong>
                  <code class="code-pill">{{ descriptor.id }}</code>
                </span>
                <small class="muted">{{ descriptor.type }}</small>
              </div>
              <span class="chip warn"><i class="dot" />Offline</span>
            </a>
          </div>
        </section>

        <p v-if="visible.length === 0" class="dim">Nobody shares anything yet.</p>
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
  justify-content: space-between;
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
  padding: 1rem 1.25rem 2.5rem;
}
.stage-inner {
  max-width: 62rem;
  display: grid;
  gap: 1.15rem;
}
.stat-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr));
  gap: 0.5rem;
}
.stat-card {
  padding: 0.65rem 0.8rem;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  display: grid;
  gap: 0.1rem;
  color: inherit;
  text-decoration: none;
}
.link-card:hover {
  border-color: var(--border-default);
  background: var(--bg-elevated);
  text-decoration: none;
}
.stat-card small {
  font-size: 0.68rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
}
.stat-card strong {
  font-size: 1.35rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}
.warn {
  color: var(--warn);
}
.sec {
  display: grid;
  gap: 0.4rem;
}
.obj-row {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  padding: 0.5rem 0.75rem;
  color: inherit;
  text-decoration: none;
}
.obj-row + .obj-row {
  border-top: 1px solid var(--border-subtle);
}
.obj-row:hover {
  background: var(--bg-elevated);
  text-decoration: none;
}
.obj-main {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 0.05rem;
}
.obj-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.45rem;
}
</style>
