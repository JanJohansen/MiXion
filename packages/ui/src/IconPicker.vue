<script setup lang="ts">
// Chooses an icon by its name, or by what it is about.
import { computed, ref, useId } from "vue";
import Icon from "./Icon.vue";

const model = defineModel<string>({ required: true });
/** More than can be looked through. A word finds the others. */
const MOST = 96;

const isOpen = ref(false);
const search = ref("");
const names = ref<Record<string, string>>({});
const problem = ref("");
const id = useId();

async function open() {
  isOpen.value = !isOpen.value;
  if (Object.keys(names.value).length > 0) return;
  try {
    const answer = await fetch("/icons/names.json");
    if (!answer.ok) throw new Error();
    names.value = await answer.json();
  } catch {
    problem.value = "The icons are not there. MiXion may need a restart.";
  }
}

const found = computed(() => {
  const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
  const all = Object.entries(names.value).filter(([name, about]) => words.every((word) => `${name} ${about}`.includes(word)));
  const isNamed = (name: string) => (words.some((word) => name.includes(word)) ? 0 : 1);
  return all.map(([name]) => name).sort((a, b) => isNamed(a) - isNamed(b));
});
function choose(name: string) {
  model.value = name;
  isOpen.value = false;
}
</script>

<template>
  <div class="picker" @keydown.esc="isOpen && ($event.stopPropagation(), $event.preventDefault(), (isOpen = false))">
    <button type="button" :aria-expanded="isOpen" :aria-controls="id" :aria-label="`Icon: ${model}`" @click="open">
      <Icon :name="model" /> {{ model }}
    </button>
    <div v-if="isOpen" :id class="choices">
      <input v-model="search" type="search" placeholder="Search, such as light or time" aria-label="Search for an icon" @keydown.enter.prevent="found[0] && choose(found[0])" />
      <p v-if="problem" class="dim">{{ problem }}</p>
      <p v-else-if="Object.keys(names).length === 0" class="dim">Loading…</p>
      <div v-else class="grid">
        <button
          v-for="name in found.slice(0, MOST)"
          :key="name"
          type="button"
          class="quiet"
          :title="name"
          :aria-label="name"
          :aria-pressed="name === model"
          @click="choose(name)"
        >
          <Icon :name />
        </button>
      </div>
      <small v-if="found.length > MOST" class="dim">{{ found.length - MOST }} more. Search to find them.</small>
      <small v-else-if="found.length === 0 && Object.keys(names).length > 0" class="dim">Nothing matches the search.</small>
    </div>
  </div>
</template>

<style scoped>
.picker {
  display: grid;
  gap: 0.4rem;
  justify-items: start;
}
.choices {
  display: grid;
  gap: 0.4rem;
  width: 100%;
  padding: 0.5rem;
  border: 1px solid var(--line);
  border-radius: 0.6rem;
}
.grid {
  --icon: 1.4rem;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(2.3rem, 1fr));
  gap: 0.15rem;
  max-height: 13rem;
  overflow-y: auto;
}
.grid button {
  justify-content: center;
  padding: 0.3rem;
}
.grid [aria-pressed="true"] {
  background: var(--accent-back);
  color: var(--accent);
}
</style>
