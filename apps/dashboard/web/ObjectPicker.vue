<script setup lang="ts">
// Finds objects by words, or some of their ports. With `isMany`, several are chosen, and otherwise one.
import type { ResolvedType } from "@mixion/core";
import { useLists } from "@mixion/ui/lists";
import { matchesText } from "@mixion/ui/text";
import TypeIcon from "@mixion/ui/TypeIcon.vue";
import { computed, ref } from "vue";

const { fits = () => true, portsOf, isMany = false } = defineProps<{
  fits?: (type: ResolvedType) => boolean;
  /** With it, ports are chosen, which are written as "garden/sensor#outs.temperature". */
  portsOf?: (type: ResolvedType) => [name: string, port: { label?: string }][];
  isMany?: boolean;
}>();
const model = defineModel<string[]>({ required: true });
const { objects, types, offers } = useLists();
/** More than can be looked through. A word finds the others. */
const MOST = 60;

const search = ref("");
const found = computed(() =>
  [...objects.value.values()]
    .flatMap(({ descriptor }) => {
      const { id, name, labels, internal } = descriptor;
      const type = types.value.get(descriptor.type);
      if (!type || internal || type.tags.includes("system") || type.lineage.includes("Dashboard@1") || !fits(type)) return [];
      const ports = portsOf?.(type) ?? [["", {}] as const];
      return ports
        .map(([port, { label = port }]) => ({
          id: port ? `${id}#outs.${port}` : id,
          name: ports.length > 1 ? `${name}, ${label}` : name,
          type,
          room: labels.room,
        }))
        .filter((item) => matchesText(search.value, item.name, id, labels.room, ...type.lineage));
    })
    .sort((a, b) => a.name.localeCompare(b.name)),
);
const categoryOf = (type: string) => [...offers.value.values()].find((offer) => offer.type === type)?.category;
function choose(id: string) {
  if (!isMany) model.value = [id];
  else if (model.value.includes(id)) model.value = model.value.filter((other) => other !== id);
  else model.value = [...model.value, id];
}
</script>

<template>
  <div class="picker">
    <input
      v-model="search"
      type="search"
      placeholder="Search, such as a name or a room"
      aria-label="Search for objects"
      @keydown.enter.prevent
    />
    <div class="list">
      <label v-for="{ id, name, type, room } in found.slice(0, MOST)" :key="id" :title="id">
        <input
          :type="isMany ? 'checkbox' : 'radio'"
          :name="isMany ? undefined : 'object'"
          :checked="model.includes(id)"
          @change="choose(id)"
        />
        <TypeIcon :type :category="categoryOf(type.id)" />
        <span>{{ name }} <small v-if="room" class="dim">{{ room }}</small></span>
      </label>
      <p v-if="found.length === 0" class="dim">Nothing matches.</p>
      <p v-else-if="found.length > MOST" class="dim">{{ found.length - MOST }} more. Search to find them.</p>
    </div>
    <small v-if="isMany" class="dim">{{ model.length }} chosen</small>
  </div>
</template>

<style scoped>
.picker {
  display: grid;
  gap: 0.5rem;
}
.list {
  max-height: 16rem;
  overflow-y: auto;
}
label {
  display: flex;
  gap: 0.55rem;
  align-items: center;
  padding: 0.25rem 0.4rem;
  border-radius: 0.45rem;
}
label:hover {
  background: var(--back);
}
label input {
  flex: none;
  width: auto;
  min-height: 0;
}
</style>
