<script setup lang="ts">
// What only administrators can do.
import { computed } from "vue";
import { HOME } from "../address";
import { useStore } from "../store";
import DevicesView from "./DevicesView.vue";
import PluginsView from "./PluginsView.vue";
import SystemView from "./SystemView.vue";

const props = defineProps<{ path: string }>();
const { isAdmin, waitingCount } = useStore();
const VIEWS = [
  { path: "/plugins", title: "Plugins", view: PluginsView },
  { path: "/devices", title: "Devices", view: DevicesView },
  { path: "/system", title: "System", view: SystemView },
];
const current = computed(() => VIEWS.find(({ path }) => path === props.path) ?? VIEWS[0]!);
</script>

<template>
  <main>
    <p v-if="!isAdmin" class="dim">This browser does not have the permission to administer MiXion.</p>
    <div v-else class="content">
      <nav aria-label="Administration">
        <a
          v-for="{ path, title } in VIEWS"
          :key="path"
          :href="`#/${HOME}${path}`"
          :aria-current="path === current.path ? 'page' : undefined"
        >
          {{ title }}
          <span v-if="path === '/devices' && waitingCount > 0" class="chip warn">{{ waitingCount }} waiting</span>
        </a>
      </nav>
      <component :is="current.view" />
    </div>
  </main>
</template>

<style scoped>
main {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 1.5rem 2rem 4rem;
}
.content {
  display: grid;
  gap: 1.5rem;
  max-width: 62rem;
  margin: 0 auto;
}
nav {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
}
nav a {
  padding: 0.3rem 0.9rem;
  color: inherit;
  text-decoration: none;
  border-radius: 0.45rem;
}
nav a[aria-current] {
  color: var(--accent);
  background: var(--accent-back);
}
@media (max-width: 50rem) {
  main {
    padding: 1rem;
  }
}
</style>
