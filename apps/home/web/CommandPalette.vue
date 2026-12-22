<script setup lang="ts">
// Quick-open command palette (Ctrl+K) across apps, objects, types, offers, and administration (DESIGN 14.18).
import Icon from "@mixion/ui/Icon.vue";
import { matchesText } from "@mixion/ui/text";
import TypeIcon from "@mixion/ui/TypeIcon.vue";
import type { ResolvedType } from "@mixion/core";
import { computed, nextTick, ref, watch } from "vue";
import { HOME, SETTINGS } from "./address";
import { useStore } from "./store";

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: [] }>();

const { apps, isAdmin, lists } = useStore();
const input = ref<HTMLInputElement>();
const results = ref<HTMLElement>();
const query = ref("");
const active = ref(0);

interface Entry {
  key: string;
  title: string;
  sub: string;
  href: string;
  icon?: string;
  type?: ResolvedType;
  category?: string;
}

const categories = computed(() => {
  const map = new Map<string, string>();
  for (const offer of lists.offers.value.values()) map.set(offer.type, offer.category);
  return map;
});

const entries = computed<Entry[]>(() => {
  const q = query.value.trim();
  const result: Entry[] = [];
  for (const app of apps.value ?? []) {
    if (!q || matchesText(q, app.title, app.id, "app")) {
      result.push({ key: `app:${app.id}`, title: app.title, sub: "App", href: `#/${app.id}`, icon: app.icon || "squares-four" });
    }
  }
  if (isAdmin.value) {
    for (const [path, title, icon] of [
      ["/plugins", "Administration: Plugins", "puzzle-piece"],
      ["/clients", "Administration: Clients", "devices"],
      ["/acting", "Administration: Flows and agents", "robot"],
      ["/system", "Administration: System", "hard-drives"],
    ] as const) {
      if (!q || matchesText(q, title, path)) {
        result.push({ key: `admin:${path}`, title, sub: "Admin", href: `#/${HOME}${path}`, icon });
      }
    }
  }
  if (!q || matchesText(q, "Settings", "theme", "dark", "light", "audio")) {
    result.push({ key: "settings", title: "Settings", sub: "Browser", href: `#/${HOME}${SETTINGS}`, icon: "gear-six" });
  }
  for (const { descriptor } of lists.objects.value.values()) {
    if (descriptor.internal && !q) continue;
    if (!q || matchesText(q, descriptor.name, descriptor.id, descriptor.type, ...descriptor.lineage, ...Object.values(descriptor.labels))) {
      result.push({
        key: `obj:${descriptor.id}`,
        title: descriptor.name,
        sub: descriptor.id,
        href: `#/explorer/object/${encodeURIComponent(descriptor.id)}`,
        type: lists.types.value.get(descriptor.type),
        category: categories.value.get(descriptor.type),
      });
    }
  }
  if (q) {
    for (const type of lists.types.value.values()) {
      if (matchesText(q, type.id, type.description, ...type.tags)) {
        result.push({
          key: `type:${type.id}`,
          title: type.id,
          sub: "Type",
          href: `#/explorer/type/${encodeURIComponent(type.id)}`,
          type,
          category: categories.value.get(type.id),
        });
      }
    }
    for (const offer of lists.offers.value.values()) {
      if (matchesText(q, offer.label, offer.category, offer.type)) {
        result.push({
          key: `offer:${offer.id}`,
          title: offer.label,
          sub: `Offer · ${offer.category}`,
          href: `#/explorer/offer/${encodeURIComponent(offer.id)}`,
          type: lists.types.value.get(offer.type),
          category: offer.category,
        });
      }
    }
  }
  return result.slice(0, 40);
});

watch(
  () => props.open,
  async (isOpen) => {
    if (!isOpen) return;
    query.value = "";
    active.value = 0;
    await nextTick();
    input.value?.focus();
  },
);
// The best match is the first one, so another search begins there.
watch(query, () => (active.value = 0));
// The keys can choose one that is further down than what is shown.
watch(active, (index) => results.value?.children[index]?.scrollIntoView({ block: "nearest" }), { flush: "post" });
watch(entries, (list) => {
  if (active.value >= list.length) active.value = Math.max(0, list.length - 1);
});

function choose(entry: Entry | undefined) {
  if (!entry) return;
  location.hash = entry.href;
  emit("close");
}

function onKey(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    emit("close");
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    active.value = (active.value + 1) % Math.max(1, entries.value.length);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    active.value = (active.value - 1 + Math.max(1, entries.value.length)) % Math.max(1, entries.value.length);
  } else if (event.key === "Enter") {
    event.preventDefault();
    choose(entries.value[active.value]);
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="backdrop" @click.self="emit('close')" @keydown="onKey">
      <div class="palette" role="dialog" aria-modal="true" aria-label="Quick open">
        <div class="top">
          <Icon name="magnifying-glass" class="glass" />
          <input
            ref="input"
            v-model="query"
            type="text"
            placeholder="Jump to object, type, offer, app, or setting…"
            aria-label="Quick open"
            autocomplete="off"
          />
          <kbd>Esc</kbd>
        </div>
        <div ref="results" class="results">
          <button
            v-for="(entry, index) in entries"
            :key="entry.key"
            type="button"
            class="row"
            :class="{ active: index === active }"
            @mouseenter="active = index"
            @click="choose(entry)"
          >
            <TypeIcon v-if="entry.type" :type="entry.type" :category="entry.category" />
            <span v-else class="app-ic"><Icon :name="entry.icon ?? 'squares-four'" /></span>
            <span class="title">{{ entry.title }}</span>
            <small class="mono">{{ entry.sub }}</small>
          </button>
          <p v-if="entries.length === 0" class="muted empty">No matches.</p>
        </div>
        <footer>
          <span><kbd>↑↓</kbd> navigate</span>
          <span><kbd>↵</kbd> open</span>
          <span><kbd>Ctrl+B</kbd> toggle sidebar</span>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgb(0 0 0 / 0.52);
  display: grid;
  justify-items: center;
  align-items: start;
  padding-top: 11vh;
}
.palette {
  width: min(35rem, calc(100vw - 1.5rem));
  background: var(--bg-surface);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-pop);
  overflow: hidden;
  display: grid;
}
.top {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  padding: 0.6rem 0.75rem;
  border-bottom: 1px solid var(--border-subtle);
}
.glass {
  color: var(--text-muted);
  --icon: 0.95rem;
}
.top input {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font-size: 0.85rem;
}
.top input:focus {
  outline: none;
}
.results {
  max-height: 20rem;
  overflow-y: auto;
  padding: 0.35rem;
  display: grid;
  gap: 1px;
}
.row {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  width: 100%;
  min-height: 0;
  padding: 0.35rem 0.5rem;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  font-weight: 400;
  text-align: left;
}
.row.active,
.row:hover {
  background: var(--accent-subtle);
}
.app-ic {
  display: inline-grid;
  place-items: center;
  width: 1.3rem;
  height: 1.3rem;
  border-radius: 5px;
  background: var(--bg-elevated);
  color: var(--text-secondary);
  --icon: 0.85rem;
}
.title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.row small {
  color: var(--text-muted);
  font-size: 0.7rem;
  max-width: 48%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.empty {
  padding: 0.75rem;
  text-align: center;
}
footer {
  display: flex;
  gap: 0.85rem;
  padding: 0.35rem 0.75rem;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-sidebar);
  color: var(--text-muted);
  font-size: 0.68rem;
}
kbd {
  padding: 0 0.3rem;
  border-radius: 3px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  font-family: "JetBrains Mono", "Cascadia Code", ui-monospace, monospace;
  font-size: 0.64rem;
  color: var(--text-secondary);
}
</style>
