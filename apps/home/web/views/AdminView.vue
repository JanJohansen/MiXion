<script setup lang="ts">
// What only administrators can do, and Settings, which everybody has.
import Icon from "@mixion/ui/Icon.vue";
import Workbench from "@mixion/ui/Workbench.vue";
import { computed } from "vue";
import { HOME, SETTINGS } from "../address";
import { useStore } from "../store";
import ActingView from "./ActingView.vue";
import DevicesView from "./DevicesView.vue";
import PluginsView from "./PluginsView.vue";
import SettingsView from "./SettingsView.vue";
import SystemView from "./SystemView.vue";

const props = defineProps<{ path: string }>();
const { isAdmin, waitingCount } = useStore();
const VIEWS = [
  { path: "/plugins", title: "Plugins", icon: "puzzle-piece", view: PluginsView },
  { path: "/devices", title: "Devices", icon: "devices", view: DevicesView },
  { path: "/acting", title: "Flows and agents", icon: "robot", view: ActingView },
  { path: "/system", title: "System", icon: "hard-drives", view: SystemView },
];
const current = computed(() => VIEWS.find(({ path }) => path === props.path) ?? VIEWS[0]!);
</script>

<template>
  <Workbench v-if="path === SETTINGS" title="Settings" label="Settings" in-frame is-page>
    <template #side>
      <a :href="`#/${HOME}${SETTINGS}`" class="item selected"><Icon name="browser" />This browser</a>
    </template>
    <SettingsView />
  </Workbench>
  <Workbench v-else title="Administration" label="Administration" in-frame is-page>
    <template v-if="isAdmin" #side>
      <a
        v-for="{ path: to, title, icon } in VIEWS"
        :key="to"
        :href="`#/${HOME}${to}`"
        class="item"
        :class="{ selected: to === current.path }"
        :aria-current="to === current.path ? 'page' : undefined"
      >
        <Icon :name="icon" />
        {{ title }}
        <span v-if="to === '/devices' && waitingCount > 0" class="chip warn">{{ waitingCount }} waiting</span>
      </a>
    </template>
    <p v-if="!isAdmin" class="dim">This browser does not have the permission to administer MiXion.</p>
    <component :is="current.view" v-else />
  </Workbench>
</template>

<style scoped>
.item {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}
.item .icon {
  color: var(--dim);
}
.item.selected,
.item.selected .icon {
  color: var(--accent);
}
.chip {
  margin-left: auto;
}
</style>
