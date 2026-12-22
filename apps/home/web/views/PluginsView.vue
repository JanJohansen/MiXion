<script setup lang="ts">
// What is installed, as the Host describes it. Administrators approve plugins here, turn them
// off and on, and restart their programs (DESIGN 14.2, 14.18).
import type { Json } from "@mixion/core";
import Icon from "@mixion/ui/Icon.vue";
import { computed, ref } from "vue";
import { contentsOf, type PluginAbout } from "../logic";
import { useStore } from "../store";
import SettingsForm from "./SettingsForm.vue";

const { about, states, settings, lists, pluginCalls } = useStore();
const { objects, offers, types } = lists;

const inExplorer = (section: string, id: string) => `#/explorer/${section}/${id}`;
const PARTS = {
  server: "a program",
  web: "a web app",
  nodeTypes: "node types for flows",
  controls: "a look for its nodes",
};
const PROGRAM = {
  running: "running",
  restarting: "failed, and is being restarted",
  stopped: "stopped",
  unapproved: "not approved",
  unconfigured: "needs settings",
  off: "turned off",
  none: "",
};
/** What somebody should know before they approve a plugin. */
const WARNINGS = {
  server: "Its program can also use the files and the network of the machine that MiXion runs on.",
  web: "Its web app can do everything that the browser showing it may do.",
  nodeTypes: "Its nodes can do everything that the flow server can.",
  controls: "The look of its nodes can do everything that the browser showing it may do.",
};

const plugins = computed(() => {
  const known = about.value;
  const all = Object.entries(known).map(([id, plugin]) => ({
    id,
    ...plugin,
    program: states.value[id]?.program ?? "none",
    contents: contentsOf(id, known, {
      objects: [...objects.value.values()].map(({ descriptor }) => descriptor),
      offers: [...offers.value.values()],
    }),
  }));
  // Those that wait for an answer first, and our own last.
  const rank = ({ isOwn, program }: (typeof all)[number]) => (isOwn ? 2 : ["unapproved", "unconfigured"].includes(program) ? 0 : 1);
  return all.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
});

/** Unapproved or unconfigured plugins open by default; others toggle on row click. */
const toggled = ref<Record<string, boolean>>({});
const isExpanded = (id: string, program: string) =>
  Object.hasOwn(toggled.value, id) ? toggled.value[id]! : program === "unapproved" || program === "unconfigured";
const toggle = (id: string, program: string) => (toggled.value = { ...toggled.value, [id]: !isExpanded(id, program) });

/** The plugin that something is being done with. */
const busy = ref("");
const problem = ref<{ plugin: string; text: string } | null>(null);
async function attempt(plugin: string, action: () => Promise<unknown>) {
  busy.value = plugin;
  problem.value = null;
  try {
    await action();
  } catch (error) {
    problem.value = { plugin, text: (error as Error).message };
  } finally {
    busy.value = "";
  }
}
/** With what is shown here, so that nothing else can be approved. */
const approve = (plugin: string, { asksFor, parts }: PluginAbout) => {
  toggled.value = { ...toggled.value, [plugin]: true };
  return attempt(plugin, () => pluginCalls.approve({ plugin, asksFor, parts }));
};
/** Counted, to empty the form when the settings have been saved. */
const saved = ref<Record<string, number>>({});
const configure = (plugin: string, values: Record<string, Json>, clear: string[]) =>
  attempt(plugin, async () => {
    await pluginCalls.configure({ plugin, values, clear });
    saved.value[plugin] = (saved.value[plugin] ?? 0) + 1;
  });
const ALL = "*";
/** A connector can have hundreds of objects. The Explorer shows them all. */
const MOST = 20;
</script>

<template>
  <article class="view">
    <header class="top">
      <div class="top-left">
        <h1>Plugins</h1>
        <span v-if="plugins.length > 0" class="chip">{{ plugins.length }} installed</span>
      </div>
      <button type="button" :disabled="!!busy" @click="attempt(ALL, () => pluginCalls.refresh())">
        Look for new plugins
      </button>
    </header>
    <p v-if="problem?.plugin === ALL" class="problem" role="alert">{{ problem.text }}</p>
    <p v-if="plugins.length === 0" class="dim">The Host is not running.</p>

    <div v-else class="panel list">
      <section v-for="plugin in plugins" :key="plugin.id" class="plugin" :data-plugin="plugin.id">
        <div class="row-head" @click="toggle(plugin.id, plugin.program)">
          <!-- The whole row can be pressed with a mouse, and this with the keyboard. -->
          <button
            type="button"
            class="quiet icon-only"
            :aria-label="`Show or hide the details of ${plugin.title}`"
            :aria-expanded="isExpanded(plugin.id, plugin.program)"
            @click.stop="toggle(plugin.id, plugin.program)"
          >
            <Icon name="caret-right" filled class="caret" :class="{ open: isExpanded(plugin.id, plugin.program) }" />
          </button>
          <span v-if="plugin.icon.startsWith('/icons/')" class="letter"><Icon :name="plugin.icon" /></span>
          <Icon v-else-if="plugin.icon" :name="plugin.icon" class="picture" />
          <span v-else class="letter" aria-hidden="true">{{ plugin.title.slice(0, 1).toUpperCase() }}</span>
          <div class="summary">
            <div class="title-line">
              <h2>{{ plugin.title }}</h2>
              <span v-if="plugin.version" class="mono muted">v{{ plugin.version }}</span>
              <span v-if="plugin.isOwn" class="chip">part of MiXion</span>
              <span
                v-if="plugin.program !== 'none'"
                class="chip"
                :class="plugin.program === 'running' ? 'good' : 'warn'"
              >
                <i class="dot" />{{ PROGRAM[plugin.program] }}
              </span>
            </div>
            <p v-if="plugin.description" class="muted desc">{{ plugin.description }}</p>
          </div>
          <div class="actions" @click.stop>
            <button
              v-if="plugin.program === 'unapproved'"
              type="button"
              class="main"
              :disabled="!!busy"
              @click="approve(plugin.id, plugin)"
            >
              {{ busy === plugin.id ? "Starting…" : "Approve and start" }}
            </button>
            <button
              v-else-if="plugin.program === 'off'"
              type="button"
              :disabled="!!busy"
              @click="attempt(plugin.id, () => pluginCalls.turnOn({ plugin: plugin.id }))"
            >
              Turn on
            </button>
            <template v-else>
              <button
                v-if="plugin.parts.includes('server') && plugin.program !== 'unconfigured'"
                type="button"
                :disabled="!!busy"
                @click="attempt(plugin.id, () => pluginCalls.restart({ plugin: plugin.id }))"
              >
                Restart
              </button>
              <button
                v-if="!plugin.isOwn"
                type="button"
                class="quiet"
                :disabled="!!busy"
                @click="attempt(plugin.id, () => pluginCalls.turnOff({ plugin: plugin.id }))"
              >
                Turn off
              </button>
            </template>
          </div>
        </div>

        <p v-if="problem?.plugin === plugin.id" class="problem row-problem" role="alert">{{ problem.text }}</p>

        <div v-if="isExpanded(plugin.id, plugin.program)" class="body">
          <p v-if="plugin.author || plugin.license || plugin.homepage || plugin.repository" class="muted facts">
            <span v-if="plugin.author">By {{ plugin.author }}</span>
            <span v-if="plugin.license">{{ plugin.license }}</span>
            <a v-if="plugin.homepage" :href="plugin.homepage" target="_blank" rel="noreferrer">Homepage</a>
            <a v-if="plugin.repository" :href="plugin.repository" target="_blank" rel="noreferrer">Source code</a>
          </p>
          <dl>
            <dt>Contains</dt>
            <dd>{{ plugin.parts.map((part) => PARTS[part]).join(", ") || "nothing that runs" }}</dd>
            <template v-if="plugin.asksFor.length > 0">
              <dt>{{ plugin.program === "unapproved" ? "Asks to" : "Asked to" }}</dt>
              <dd>
                <div v-for="line in plugin.asksFor" :key="line">{{ line }}</div>
              </dd>
            </template>
            <template v-if="plugin.contents.nodes.length > 0">
              <dt>Nodes</dt>
              <dd class="items">
                <a v-for="{ id, type, label } in plugin.contents.nodes" :key="id" :href="inExplorer('type', type)" :title="types.get(type)?.description">{{ label }}</a>
              </dd>
            </template>
            <template v-if="plugin.contents.offers.length > 0">
              <dt>Offers</dt>
              <dd class="items">
                <a v-for="{ id, label } in plugin.contents.offers" :key="id" :href="inExplorer('offer', id)">{{ label }}</a>
              </dd>
            </template>
            <template v-if="plugin.contents.objects.length > 0">
              <dt>Objects</dt>
              <dd class="items">
                <a v-for="{ id, name } in plugin.contents.objects.slice(0, MOST)" :key="id" :href="inExplorer('object', id)">{{ name }}</a>
                <span v-if="plugin.contents.objects.length > MOST" class="muted">
                  and {{ plugin.contents.objects.length - MOST }} more
                </span>
              </dd>
            </template>
          </dl>
          <ul v-if="plugin.program === 'unapproved'" class="warnings">
            <li v-for="part in plugin.parts" :key="part">{{ WARNINGS[part] }}</li>
            <li>Only approve plugins that you trust.</li>
          </ul>
          <details
            v-if="settings[plugin.id] && plugin.program !== 'unapproved'"
            :open="plugin.program === 'unconfigured'"
          >
            <summary>Settings</summary>
            <SettingsForm
              :key="saved[plugin.id]"
              :settings="settings[plugin.id]!"
              :is-running="plugin.program !== 'off' && plugin.program !== 'unconfigured'"
              :disabled="!!busy"
              @save="(values, clear) => configure(plugin.id, values, clear)"
              @detect="attempt(plugin.id, () => pluginCalls.detect({ plugin: plugin.id }))"
            />
          </details>
        </div>
      </section>
    </div>
  </article>
</template>

<style scoped>
.top {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.6rem;
  padding-bottom: 0.6rem;
  border-bottom: 1px solid var(--border-subtle);
}
.top-left {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}
.list {
  overflow: hidden;
}
.plugin + .plugin {
  border-top: 1px solid var(--border-subtle);
}
.row-head {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  padding: 0.55rem 0.75rem;
  cursor: pointer;
}
.row-head:hover {
  background: var(--bg-elevated);
}
.caret {
  --icon: 0.68rem;
  color: var(--text-muted);
  transition: transform 0.1s;
}
.caret.open {
  transform: rotate(90deg);
}
.letter {
  display: grid;
  flex: none;
  place-content: center;
  width: 1.75rem;
  height: 1.75rem;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--accent);
  background: var(--accent-subtle);
  border-radius: 5px;
  --icon: 1rem;
}
.picture {
  --icon: 1.75rem;
}
.summary {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 0.1rem;
}
.title-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.5rem;
}
h2 {
  font-size: 0.84rem;
}
.desc {
  font-size: 0.74rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 0.35rem;
}
.row-problem {
  padding: 0 0.75rem 0.55rem 3.2rem;
}
.body {
  display: grid;
  gap: 0.55rem;
  padding: 0.7rem 0.9rem 0.85rem 3.2rem;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-canvas);
  font-size: 0.77rem;
}
.facts,
.items {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.75rem;
  align-items: center;
}
.warnings {
  margin: 0;
  padding-left: 1.1rem;
  color: var(--warn);
}
dl {
  display: grid;
  grid-template-columns: 5rem minmax(0, 1fr);
  gap: 0.25rem 0.85rem;
  margin: 0;
}
dt {
  color: var(--text-muted);
}
dd {
  margin: 0;
}
summary {
  cursor: pointer;
  color: var(--text-secondary);
  font-weight: 500;
}
</style>
