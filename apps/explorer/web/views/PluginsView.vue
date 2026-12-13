<script setup lang="ts">
// What is installed, as the Host describes it: what each plugin is, and what it contains.
import type { RemoteObject } from "@mixion/sdk";
import { useValue } from "@mixion/sdk/vue";
import { computed } from "vue";
import { contentsOf, type PluginAbout, type PluginState } from "../logic";
import { routeTo } from "../route";
import { useStore } from "../store";

const { objects, offers, types } = useStore();

const host = computed(() => {
  const items = [...objects.value.values()].map(({ object }) => object as unknown as RemoteObject);
  return items.find(({ descriptor }) => descriptor.type === "mixion.Host@1");
});
const { value: about } = useValue<Record<string, PluginAbout>>(() => host.value?.port("outs.about"));
const { value: states } = useValue<Record<string, PluginState>>(() => host.value?.port("outs.plugins"));

const PARTS = {
  server: "a program",
  web: "a web app",
  operators: "nodes for flows",
};
const PROGRAM = {
  running: "running",
  restarting: "failed, and is being restarted",
  stopped: "stopped",
  unapproved: "not approved",
  none: "",
};

const plugins = computed(() => {
  const known = about.value ?? {};
  const all = Object.entries(known).map(([id, plugin]) => ({
    id,
    ...plugin,
    program: states.value?.[id]?.program ?? "none",
    contents: contentsOf(id, known, {
      objects: [...objects.value.values()].map(({ descriptor }) => descriptor),
      offers: [...offers.value.values()],
    }),
  }));
  // Those from others first, since somebody chose them.
  return all.sort((a, b) => Number(a.isOwn) - Number(b.isOwn) || a.title.localeCompare(b.title));
});
</script>

<template>
  <article class="view">
    <h1>Plugins</h1>
    <p v-if="!host" class="dim">The Host is not running, or this browser may not see it.</p>
    <section v-for="plugin in plugins" :key="plugin.id" class="panel plugin" :data-plugin="plugin.id">
      <img v-if="plugin.icon" :src="plugin.icon" alt="" width="44" height="44" />
      <span v-else class="letter" aria-hidden="true">{{ plugin.title.slice(0, 1).toUpperCase() }}</span>
      <div class="text">
        <header>
          <h2>{{ plugin.title }}</h2>
          <span v-if="plugin.isOwn" class="chip">part of MiXion</span>
          <span v-if="plugin.program !== 'none'" class="chip" :class="{ warn: plugin.program !== 'running' }">
            {{ PROGRAM[plugin.program] }}
          </span>
        </header>
        <p v-if="plugin.description">{{ plugin.description }}</p>
        <p class="dim facts">
          <span v-if="plugin.version">Version {{ plugin.version }}</span>
          <span v-if="plugin.author">By {{ plugin.author }}</span>
          <span v-if="plugin.license">{{ plugin.license }}</span>
          <a v-if="plugin.homepage" :href="plugin.homepage" target="_blank" rel="noreferrer">Homepage</a>
          <a v-if="plugin.repository" :href="plugin.repository" target="_blank" rel="noreferrer">Source code</a>
          <a v-if="plugin.parts.includes('web') && plugin.program !== 'unapproved'" :href="`../${plugin.id}/`">Open</a>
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
              <a v-for="{ id, type, label } in plugin.contents.nodes" :key="id" :href="routeTo('type', type)" :title="types.get(type)?.description">{{ label }}</a>
            </dd>
          </template>
          <template v-if="plugin.contents.offers.length > 0">
            <dt>Offers</dt>
            <dd class="items">
              <a v-for="{ id, label } in plugin.contents.offers" :key="id" :href="routeTo('offer', id)">{{ label }}</a>
            </dd>
          </template>
          <template v-if="plugin.contents.objects.length > 0">
            <dt>Objects</dt>
            <dd class="items">
              <a v-for="{ id, name } in plugin.contents.objects" :key="id" :href="routeTo('object', id)">{{ name }}</a>
            </dd>
          </template>
        </dl>
        <p v-if="plugin.program === 'unapproved'">
          Approve it at the terminal, if you trust it, and restart MiXion:
          <code>bun mixion plugin approve {{ plugin.id }}</code>
        </p>
      </div>
    </section>
  </article>
</template>

<style scoped>
.plugin {
  display: grid;
  grid-template-columns: 2.75rem minmax(0, 1fr);
  gap: 1rem;
  padding: 1rem;
}
.letter {
  display: grid;
  place-content: center;
  width: 2.75rem;
  height: 2.75rem;
  font-size: 1.3rem;
  font-weight: 600;
  color: var(--accent);
  background: var(--accent-back);
  border-radius: 0.6rem;
}
.text {
  display: grid;
  gap: 0.5rem;
}
header,
.facts,
.items {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.8rem;
  align-items: center;
}
h2 {
  font-size: 1.05rem;
}
dl {
  display: grid;
  grid-template-columns: 5rem minmax(0, 1fr);
  gap: 0.3rem 1rem;
  margin: 0;
}
dt {
  color: var(--dim);
}
dd {
  margin: 0;
}
</style>
