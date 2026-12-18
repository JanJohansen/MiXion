<script setup lang="ts">
// What somebody chooses for this browser alone. It is kept here, and not on the hub.
import { firstApp, theme, THEMES } from "@mixion/ui/frame";
import { useStore } from "../store";

const { apps } = useStore();
</script>

<template>
  <article class="view">
    <header>
      <h1>Settings</h1>
      <p class="dim">They are for this browser. Others keep theirs.</p>
    </header>
    <fieldset class="panel">
      <legend>Look</legend>
      <label v-for="(text, key) in THEMES" :key="key"><input v-model="theme" type="radio" name="theme" :value="key" /> {{ text }}</label>
    </fieldset>
    <label class="panel field">
      Begin with
      <select v-model="firstApp">
        <option value="">The first app</option>
        <option v-for="{ id, title } in apps" :key="id" :value="id">{{ title }}</option>
      </select>
    </label>
    <p v-if="apps?.some(({ id }) => id === 'audio')" class="panel">
      The microphone and the speaker of this browser are in <a href="#/audio">Audio</a>.
    </p>
  </article>
</template>

<style scoped>
.panel {
  margin: 0;
  padding: 0.8rem 1.1rem;
}
fieldset {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem 1.4rem;
}
legend {
  padding: 0 0.4rem;
  color: var(--dim);
  font-size: 0.85rem;
}
.field {
  display: flex;
  align-items: center;
  gap: 1rem;
}
</style>
