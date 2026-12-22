<script setup lang="ts">
// Everything that can be put into a flow: what others offer to create, and all live objects.
import { useOpenGroups } from "@mixion/ui/groups";
import GroupTitle from "@mixion/ui/GroupTitle.vue";
import { groupByClient, matchesText } from "@mixion/ui/text";
import TypeIcon from "@mixion/ui/TypeIcon.vue";
import { computed, ref } from "vue";
import { type FlowNode, isShared } from "../shared/flow";
import { compareCategories, newestOnly } from "./logic";
import { useStore } from "./store";

export interface PaletteItem {
  id: string;
  label: string;
  hint: string;
  /** For its icon. */
  type?: string;
  category?: string;
  /** Where it is, for a device. */
  room?: string;
  /** More that it can be found by. */
  words?: string[];
  node: FlowNode;
}
const emit = defineEmits<{ add: [item: PaletteItem] }>();

/** Flows cannot be nodes yet, and the flow server may not use the others. */
const HIDDEN = ["Flow@1", "Clients@1", "Plugins@1", "Network@1", "Flows@1", "Functions@1", "SharedValues@1", "ScenesMaker@1", "Dashboard@1"];

const { lists, around } = useStore();
const search = ref("");

const groups = computed(() => {
  const nodeTypes = new Map<string, PaletteItem[]>();
  for (const { id, type, label, category } of newestOnly([...lists.offers.value.values()])) {
    // A shared value is made once, and is then an object.
    if (HIDDEN.includes(type) || isShared(type)) continue;
    const { description: hint = type } = around.type(type) ?? {};
    const item = { id, label, hint, type, category, node: { create: type } };
    nodeTypes.set(category || "Other", [...(nodeTypes.get(category || "Other") ?? []), item]);
  }
  const devices = [...lists.objects.value.values()].filter(
    ({ descriptor }) => !descriptor.internal && !HIDDEN.some((type) => descriptor.lineage.includes(type)),
  );
  const isOurs = ({ descriptor }: (typeof devices)[number]) => isShared(descriptor.type);
  const shared = devices.filter(isOurs).sort((a, b) => a.descriptor.name.localeCompare(b.descriptor.name));
  const isShown = (group: string) => (item: PaletteItem) => matchesText(search.value, item.label, item.hint, group, ...(item.words ?? []));
  return [
    {
      title: "Shared values",
      items: shared.map(({ descriptor: { id, name, description, type } }): PaletteItem => ({
        id,
        label: name,
        hint: description ?? around.type(type)?.description ?? "",
        type,
        node: { object: id },
      })),
    },
    ...[...nodeTypes].sort(([a], [b]) => compareCategories(a, b)).map(([title, items]) => ({ title, items })),
    ...groupByClient(devices.filter((item) => !isOurs(item))).map(({ client, items }) => ({
      title: client,
      items: items.map(({ descriptor: { id, name, description, type, lineage, labels } }): PaletteItem => ({
        id,
        label: name,
        hint: [description, type, id].filter(Boolean).join("\n"),
        type,
        ...(labels.room && { room: labels.room }),
        words: [...lineage, ...Object.values(labels)],
        node: { object: id },
      })),
    })),
  ]
    .map(({ title, items }) => ({ title, items: items.filter(isShown(title)) }))
    .filter(({ items }) => items.length > 0);
});

const { shown, isAnyOpen, toggle, toggleAll } = useOpenGroups("mixion-flow-palette", groups, () => ({ isSearching: search.value.trim() !== "" }));

function drag(event: DragEvent, item: PaletteItem) {
  event.dataTransfer?.setData("application/x-mixion-node", JSON.stringify(item));
}
</script>

<template>
  <aside aria-label="Palette">
    <input v-model="search" type="search" placeholder="Find a node" aria-label="Find a node" />
    <div class="list">
      <button v-if="search.trim() === ''" type="button" class="quiet all" @click="toggleAll">
        {{ isAnyOpen ? "Collapse all" : "Expand all" }}
      </button>
      <section v-for="{ title, items, isOpen } in shown" :key="title">
        <GroupTitle :title :count="items.length" :is-open :disabled="search.trim() !== ''" @toggle="toggle(title, $event)" />
        <div v-for="item in isOpen ? items : []" :key="item.id" class="item">
          <button
            type="button"
            draggable="true"
            :title="item.hint"
            @dragstart="drag($event, item)"
            @click="emit('add', item)"
          >
            <TypeIcon :type="around.type(item.type ?? '')" :category="item.category" />
            <span>{{ item.label }} <small v-if="item.room" class="dim">{{ item.room }}</small></span>
          </button>
          <slot name="item" :type="'create' in item.node ? item.node.create : undefined" :object="'object' in item.node ? item.node.object : undefined" :label="item.label" />
        </div>
      </section>
      <p v-if="groups.length === 0" class="dim">Nothing matches the search.</p>
    </div>
    <slot />
  </aside>
</template>

<style scoped>
aside {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 0.6rem;
  min-height: 0;
}
.list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
section {
  margin-bottom: 0.4rem;
}
.all {
  padding: 0.1rem 0.5rem;
  font-size: 0.82rem;
}
.item {
  display: flex;
  border-radius: 0.45rem;
}
.item:hover {
  background: var(--back);
}
.item > button:first-child {
  display: flex;
  flex: 1;
  gap: 0.55rem;
  align-items: center;
  min-width: 0;
  padding: 0.2rem 0.5rem;
  border-color: transparent;
  background: none;
  text-align: left;
  /* All of it, since names often differ only at the end: "Button (1)" and "Button (2)". */
  overflow-wrap: anywhere;
  cursor: grab;
}
</style>
