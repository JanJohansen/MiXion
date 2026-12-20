<script setup lang="ts">
// What somebody chooses for this browser alone. It is kept here, and not on the hub (DESIGN 14.2, 14.18).
import { firstApp, theme, THEMES } from "@mixion/ui/frame";
import Icon from "@mixion/ui/Icon.vue";
import { useStore } from "../store";
import SoundPanel from "./SoundPanel.vue";

const { apps } = useStore();
const THEME_ICONS: Record<keyof typeof THEMES, string> = {
  system: "desktop",
  light: "sun",
  dark: "moon",
};
</script>

<template>
  <article class="view settings">
    <header class="head">
      <h1>Settings</h1>
      <span class="muted">Applies to this browser only. Other browsers keep theirs.</span>
    </header>

    <section class="group">
      <h2 class="sec-heading">Appearance &amp; Startup</h2>
      <div class="panel">
        <div class="pref-row">
          <div class="pref-label">
            <strong>Look</strong>
            <small class="muted">Theme used across the workbench and installed app chrome.</small>
          </div>
          <div class="segmented" role="radiogroup" aria-label="Look">
            <label v-for="(text, key) in THEMES" :key="key">
              <input v-model="theme" type="radio" name="theme" :value="key" />
              <Icon :name="THEME_ICONS[key]" />
              {{ text }}
            </label>
          </div>
        </div>
        <div class="pref-row">
          <div class="pref-label">
            <label for="begin-with"><strong>Begin with</strong></label>
            <small class="muted">App opened first when navigating to MiXion root.</small>
          </div>
          <select id="begin-with" v-model="firstApp" aria-label="Begin with">
            <option value="">The first app</option>
            <option v-for="{ id, title } in apps" :key="id" :value="id">{{ title }}</option>
          </select>
        </div>
      </div>
    </section>

    <section class="group">
      <h2 class="sec-heading">Voice &amp; Audio</h2>
      <SoundPanel />
    </section>
  </article>
</template>

<style scoped>
.settings {
  max-width: 44rem;
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.35rem 0.8rem;
  padding-bottom: 0.6rem;
  border-bottom: 1px solid var(--border-subtle);
}
.group {
  display: grid;
  gap: 0.4rem;
}
.pref-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem 1.25rem;
  padding: 0.7rem 0.9rem;
}
.pref-row + .pref-row {
  border-top: 1px solid var(--border-subtle);
}
.pref-label {
  display: grid;
  gap: 0.1rem;
}
.pref-label strong {
  font-weight: 500;
}
.pref-label small {
  font-size: 0.73rem;
}
select {
  min-width: 11rem;
}
</style>
