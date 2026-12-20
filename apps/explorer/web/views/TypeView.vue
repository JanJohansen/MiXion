<script setup lang="ts">
import { type Field, PORT_KINDS, type PortKind } from "@mixion/core";
import { describeType } from "@mixion/ui/text";
import TypeIcon from "@mixion/ui/TypeIcon.vue";
import { computed } from "vue";
import { routeTo } from "../route";
import { useStore } from "../store";

const props = defineProps<{ id: string }>();
const { types, objects, offers, categories } = useStore();

const type = computed(() => types.value.get(props.id));
const instances = computed(() =>
  [...objects.value.values()].filter(({ descriptor }) => descriptor.lineage.includes(props.id)),
);
const childTypes = computed(() =>
  [...types.value.values()].filter(({ id, lineage }) => id !== props.id && lineage.includes(props.id)),
);
const typeOffers = computed(() => [...offers.value.values()].filter((offer) => offer.type === props.id));

const BADGES: Record<PortKind, string> = { ins: "IN", outs: "OUT", events: "EVT", calls: "CALL" };
const describeFields = (fields: Record<string, Field>) =>
  Object.keys(fields).length > 0 ? describeType({ type: "struct", fields }) : "nothing";
const ports = computed(() => {
  const { value } = type;
  if (!value) return [];
  return PORT_KINDS.flatMap((kind) =>
    Object.entries(value[kind]).map(([name, port]) => ({
      kind,
      badge: BADGES[kind],
      id: `${kind}.${name}`,
      description: port.description,
      text:
        "data" in port
          ? describeFields(port.data)
          : "args" in port
            ? `${describeFields(port.args)} → ${describeFields(port.result)}`
            : describeType(port),
      default: "default" in port && port.default !== undefined ? JSON.stringify(port.default) : "",
    })),
  );
});
</script>

<template>
  <div v-if="!type" class="missing-box">
    <p class="dim">The type <code class="code-pill">{{ id }}</code> is not registered.</p>
  </div>
  <article v-else class="stage">
    <header class="stage-bar">
      <div class="stage-title">
        <TypeIcon class="hdr-icon" :type :category="categories.get(type.id)" />
        <h1>{{ type.name }}</h1>
        <code class="code-pill">{{ type.id }}</code>
        <span v-if="type.lineage.length > 1" class="extends muted">
          extends
          <template v-for="(parent, idx) in type.lineage.slice(1)" :key="parent">
            <template v-if="idx > 0">, </template>
            <a :href="routeTo('type', parent)">{{ parent }}</a>
          </template>
        </span>
      </div>
      <div v-if="type.tags.length > 0" class="chips">
        <span v-for="tag in type.tags" :key="tag" class="chip">{{ tag }}</span>
      </div>
    </header>

    <div class="stage-scroll">
      <div class="stage-inner">
        <p v-if="type.description" class="dim">{{ type.description }}</p>

        <section v-if="ports.length > 0" class="sec">
          <h2 class="sec-heading">Schema ({{ ports.length }} ports)</h2>
          <div class="panel table">
            <table>
              <thead>
                <tr>
                  <th>Kind</th>
                  <th>Port</th>
                  <th>Type</th>
                  <th>Default</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="port in ports" :key="port.id">
                  <td><span class="port-badge" :class="port.kind">{{ port.badge }}</span></td>
                  <td><code>{{ port.id }}</code></td>
                  <td>
                    <span class="mono dim">{{ port.text }}</span>
                    <div v-if="port.description" class="muted desc">{{ port.description }}</div>
                  </td>
                  <td>
                    <code v-if="port.default">{{ port.default }}</code>
                    <span v-else class="muted">—</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section v-if="instances.length > 0" class="sec">
          <h2 class="sec-heading">Objects ({{ instances.length }})</h2>
          <div class="panel list">
            <a v-for="{ descriptor } in instances" :key="descriptor.id" :href="routeTo('object', descriptor.id)" class="row-link">
              <span>{{ descriptor.name }}</span>
              <code class="code-pill">{{ descriptor.id }}</code>
            </a>
          </div>
        </section>

        <section v-if="childTypes.length > 0" class="sec">
          <h2 class="sec-heading">Types that extend it ({{ childTypes.length }})</h2>
          <div class="panel list">
            <a v-for="child in childTypes" :key="child.id" :href="routeTo('type', child.id)" class="row-link">
              <code class="mono">{{ child.id }}</code>
            </a>
          </div>
        </section>

        <section v-if="typeOffers.length > 0" class="sec">
          <h2 class="sec-heading">Offers ({{ typeOffers.length }})</h2>
          <div class="panel list">
            <a v-for="offer in typeOffers" :key="offer.id" :href="routeTo('offer', offer.id)" class="row-link">
              <span>{{ offer.label }}</span>
              <span class="chip">{{ offer.category }}</span>
            </a>
          </div>
        </section>
      </div>
    </div>
  </article>
</template>

<style scoped>
.missing-box {
  padding: 1.5rem;
}
.stage {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.stage-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 0.9rem;
  min-height: 2.75rem;
  padding: 0.35rem 1.25rem;
  background: var(--bg-sidebar);
  border-bottom: 1px solid var(--border-subtle);
  flex: none;
}
.stage-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.55rem;
}
.stage-title h1 {
  font-size: 0.96rem;
}
.hdr-icon {
  --type-icon: 1.7rem;
}
.extends {
  font-size: 0.74rem;
}
.stage-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0.95rem 1.25rem 3rem;
}
.stage-inner {
  max-width: 62rem;
  display: grid;
  gap: 1rem;
}
.sec {
  display: grid;
  gap: 0.38rem;
}
.table {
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
  padding: 0.45rem 0.75rem;
  vertical-align: top;
  border-top: 1px solid var(--border-subtle);
}
td:nth-child(2) code {
  white-space: nowrap;
}
tbody tr:hover td {
  background: var(--bg-elevated);
}
.desc {
  font-size: 0.72rem;
  margin-top: 0.15rem;
}
.list {
  overflow: hidden;
}
.row-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.45rem 0.75rem;
  color: inherit;
  text-decoration: none;
}
.row-link + .row-link {
  border-top: 1px solid var(--border-subtle);
}
.row-link:hover {
  background: var(--bg-elevated);
  text-decoration: none;
}
</style>
