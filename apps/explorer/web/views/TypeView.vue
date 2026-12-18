<script setup lang="ts">
import { type Field, PORT_KINDS } from "@mixion/core";
import { computed } from "vue";
import { describeType } from "@mixion/ui/text";
import { routeTo } from "../route";
import { useStore } from "../store";
import TypeIcon from "@mixion/ui/TypeIcon.vue";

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

const describeFields = (fields: Record<string, Field>) =>
  Object.keys(fields).length > 0 ? describeType({ type: "struct", fields }) : "nothing";
const ports = computed(() => {
  const { value } = type;
  if (!value) return [];
  return PORT_KINDS.flatMap((kind) =>
    Object.entries(value[kind]).map(([name, port]) => ({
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
  <p v-if="!type" class="dim">
    The type <code>{{ id }}</code> is not registered.
  </p>
  <article v-else class="view">
    <header>
      <h1>
        <TypeIcon :type :category="categories.get(type.id)" /> {{ type.name }} <span class="dim">version {{ type.version }}</span>
      </h1>
      <p v-if="type.description">{{ type.description }}</p>
      <div class="chips">
        <template v-if="type.lineage.length > 1">
          <span>Extends</span>
          <a v-for="parent in type.lineage.slice(1)" :key="parent" :href="routeTo('type', parent)">{{ parent }}</a>
        </template>
        <span v-for="tag in type.tags" :key="tag" class="chip">{{ tag }}</span>
      </div>
    </header>

    <div v-if="ports.length > 0" class="panel table">
      <table>
        <thead>
          <tr>
            <th>Port</th>
            <th>Type</th>
            <th>Default</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="port in ports" :key="port.id">
            <td>
              <code>{{ port.id }}</code>
            </td>
            <td>
              {{ port.text }}
              <div v-if="port.description" class="dim">{{ port.description }}</div>
            </td>
            <td>
              <code>{{ port.default }}</code>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <section v-if="instances.length > 0">
      <h2>Objects</h2>
      <ul>
        <li v-for="{ descriptor } in instances" :key="descriptor.id">
          <a :href="routeTo('object', descriptor.id)">{{ descriptor.name }}</a>
          <code class="dim"> {{ descriptor.id }}</code>
        </li>
      </ul>
    </section>
    <section v-if="childTypes.length > 0">
      <h2>Types that extend it</h2>
      <ul>
        <li v-for="child in childTypes" :key="child.id">
          <a :href="routeTo('type', child.id)">{{ child.id }}</a>
        </li>
      </ul>
    </section>
    <section v-if="typeOffers.length > 0">
      <h2>Offers</h2>
      <ul>
        <li v-for="offer in typeOffers" :key="offer.id">
          <a :href="routeTo('offer', offer.id)">{{ offer.label }}</a>
        </li>
      </ul>
    </section>
  </article>
</template>

<style scoped>
header {
  display: grid;
  gap: 0.5rem;
}
.table {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
}
th {
  text-align: left;
  font-weight: 600;
  color: var(--dim);
}
th,
td {
  padding: 0.5rem 1rem;
  vertical-align: top;
}
td:first-child code {
  white-space: nowrap;
}
tbody tr {
  border-top: 1px solid var(--line);
}
ul {
  margin: 0.4rem 0 0;
  padding-left: 1.2rem;
}
</style>
