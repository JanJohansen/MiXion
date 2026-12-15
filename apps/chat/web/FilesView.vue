<script setup lang="ts">
// Instructions and skills that agents can share (DESIGN 14.7).
import type { DefinitionOf, RemoteObject } from "@mixion/sdk";
import { computed, onScopeDispose, ref, watch } from "vue";
import { addressOf } from "./logic";
import { useChat } from "./store";

const { instructions, skills, files } = useChat();

/** When each skill is used, or what is wrong with it. */
const about = ref<Record<string, { description?: string; problem?: string }>>({});
const stops = new Map<string, () => void>();
watch(
  skills,
  (all) => {
    for (const { id, object } of all) {
      if (stops.has(id)) continue;
      const { outs } = object as RemoteObject<DefinitionOf<"Skill@1">>;
      const tell = (part: object) => (about.value = { ...about.value, [id]: { ...about.value[id], ...part } });
      const both = [
        outs.description.subscribe((description) => tell({ description: description ?? "" })),
        outs.problem.subscribe((problem) => tell({ problem: problem ?? "" })),
      ];
      stops.set(id, () => both.forEach((stop) => stop()));
    }
  },
  { immediate: true },
);
onScopeDispose(() => stops.forEach((stop) => stop()));

const kind = ref<"instructions" | "skill">("instructions");
const name = ref("");
const description = ref("");
const text = ref("");
const problem = ref("");
const isSaving = ref(false);
const isComplete = computed(() => name.value.trim() && text.value.trim() && (kind.value === "instructions" || description.value.trim()));

async function create() {
  isSaving.value = true;
  problem.value = "";
  try {
    const { calls } = files.value!;
    const given = { name: name.value, text: text.value };
    const { object } =
      kind.value === "skill"
        ? await calls.createSkill({ ...given, description: description.value })
        : await calls.createInstructions(given);
    location.hash = addressOf("file", object);
  } catch (error) {
    problem.value = (error as Error).message;
  } finally {
    isSaving.value = false;
  }
}
</script>

<template>
  <article class="page">
    <h1>Instructions and skills</h1>
    <p class="dim">
      Several agents can share them, and they are chosen on each agent. They are files, so you can also change them in
      an editor.
    </p>
    <section class="panel">
      <h2>Instructions</h2>
      <p class="dim">How an agent should behave. It has them in every conversation.</p>
      <a v-for="{ id, descriptor } in instructions" :key="id" :href="addressOf('file', id)">{{ descriptor.name }}</a>
      <p v-if="instructions.length === 0">There are none yet.</p>
    </section>
    <section class="panel">
      <h2>Skills</h2>
      <p class="dim">What an agent reads only when it needs it, such as how to do a certain job.</p>
      <div v-for="{ id, descriptor } in skills" :key="id">
        <a :href="addressOf('file', id)">{{ descriptor.name }}</a>
        <small v-if="about[id]?.problem" class="warn">{{ about[id]?.problem }}</small>
        <small v-else class="dim">{{ about[id]?.description }}</small>
      </div>
      <p v-if="skills.length === 0">There are none yet.</p>
    </section>

    <form class="panel" @submit.prevent="create">
      <h2>New</h2>
      <label>
        Kind
        <select v-model="kind">
          <option value="instructions">Instructions</option>
          <option value="skill">Skill</option>
        </select>
      </label>
      <label>
        Name
        <input v-model="name" type="text" />
      </label>
      <label v-if="kind === 'skill'">
        When an agent should use it
        <input v-model="description" type="text" placeholder="When somebody asks about the garbage" />
      </label>
      <label>
        {{ kind === "skill" ? "What it should do then" : "Text" }}
        <textarea v-model="text" rows="8" />
      </label>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <div class="chips">
        <button type="submit" class="main" :disabled="!files || !isComplete || isSaving">Create</button>
      </div>
    </form>
  </article>
</template>

<style scoped>
.page {
  display: grid;
  gap: 1rem;
  max-width: 42rem;
  padding: 1.5rem 2rem 4rem;
}
.panel {
  display: grid;
  gap: 0.6rem;
  padding: 0.8rem 1rem 1rem;
}
.panel > div:not(.chips),
label {
  display: grid;
  gap: 0.2rem;
}
.warn {
  color: var(--warn);
}
</style>
