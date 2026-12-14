<script setup lang="ts">
// A bar with all web apps, and the chosen one in a frame below it. An app that has been opened
// stays open while others are shown, so nothing in it is lost.
import { ApprovalGate, useStatus } from "@mixion/sdk/vue";
import { computed, ref, watch, watchEffect } from "vue";
import { type Address, addressIn, hashOf, HOME, isSameAddress, parseAddress, urlInFrame } from "./address";
import { useRestart } from "./restart";
import { useStore } from "./store";
import AdminView from "./views/AdminView.vue";

const { apps, isAdmin, needsRestart, waitingCount } = useStore();
const { problem, isRestarting, restart } = useRestart();
const status = useStatus();
const STATUS_TEXT = { online: "", waiting: "", connecting: "Connecting…", offline: "No connection" };

const chosen = ref(parseAddress(location.hash));
window.addEventListener("hashchange", () => (chosen.value = parseAddress(location.hash)));
/** The first app, if the address does not tell. */
const current = computed<Address>(() =>
  chosen.value.app ? chosen.value : { app: apps.value?.[0]?.id ?? "", path: "" },
);
const app = computed(() => apps.value?.find(({ id }) => id === current.value.app));
watchEffect(() => {
  const title = current.value.app === HOME ? "Administration" : app.value?.title;
  document.title = title ? `${title} – MiXion` : "MiXion";
});

// --- Frames ---

/** The apps that have been opened, with the address that each of them started with. */
const opened = ref<{ id: string; url: string }[]>([]);
const frames = new Map<string, HTMLIFrameElement>();
const keepFrame = (id: string, frame: unknown) => {
  if (frame) frames.set(id, frame as HTMLIFrameElement);
  else frames.delete(id);
};
const shownIn = (id: string) => addressIn(frames.get(id)?.contentWindow?.location.href ?? "", location.origin);

// An app that has been built again since it was opened, for example after an update.
watch(apps, (now, before) => {
  for (const { id, version } of now ?? []) {
    const old = before?.find((other) => other.id === id);
    if (old && old.version !== version) frames.get(id)?.contentWindow?.location.reload();
  }
});

watch(
  [current, apps],
  ([address]) => {
    // One that has been turned off, or removed.
    opened.value = opened.value.filter(({ id }) => apps.value?.some((other) => other.id === id));
    if (!app.value) return;
    const shown = shownIn(address.app);
    if (!opened.value.some(({ id }) => id === address.app)) {
      opened.value.push({ id: address.app, url: urlInFrame(address) });
    } else if (shown && !address.path) {
      follow(address.app); // It continues where it was.
    } else if (shown && !isSameAddress(shown, address)) {
      frames.get(address.app)!.contentWindow!.location.replace(urlInFrame(address));
    }
  },
  { immediate: true },
);

/** The app has shown something else by itself, so the address of this page must tell that. */
function follow(id: string): void {
  const shown = shownIn(id);
  if (id !== current.value.app || shown?.app !== id || isSameAddress(shown, chosen.value)) return;
  history.replaceState(null, "", hashOf(shown));
  chosen.value = shown;
}

function onLoad(id: string): void {
  const shown = shownIn(id);
  const page = frames.get(id)?.contentWindow;
  if (!page || !shown) return;
  if (shown.app !== id) {
    // It has gone to another app, which has a frame of its own.
    opened.value = opened.value.filter((other) => other.id !== id);
    location.hash = hashOf(shown);
    return;
  }
  follow(id);
  page.addEventListener("hashchange", () => follow(id));
  page.document.addEventListener("click", (event) => {
    const link = (event.target as Element).closest?.("a");
    if (!link || event.defaultPrevented || event.button !== 0) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || link.hasAttribute("download")) return;
    const target = addressIn(link.href, location.origin);
    if (!target || target.app === id) return;
    event.preventDefault();
    location.hash = hashOf(target);
  });
}
</script>

<template>
  <ApprovalGate>
    <div class="page">
      <nav aria-label="Apps">
        <a class="logo" href="#/" aria-label="MiXion">
          <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
            <path d="M4 8h8" stroke="currentColor" stroke-width="2" />
            <circle cx="4" cy="8" r="3" fill="currentColor" />
            <circle cx="12" cy="8" r="3" fill="currentColor" />
          </svg>
          <span>MiXion</span>
        </a>
        <a
          v-for="{ id, title, icon } in apps"
          :key="id"
          :href="`#/${id}`"
          :aria-current="id === current.app ? 'page' : undefined"
        >
          <img v-if="icon" :src="icon" alt="" width="20" height="20" />
          {{ title }}
        </a>
        <span class="space" />
        <span v-if="STATUS_TEXT[status]" class="status" role="status">{{ STATUS_TEXT[status] }}</span>
        <button
          v-if="isAdmin && needsRestart"
          type="button"
          class="update"
          :title="problem || 'There is a new version of MiXion'"
          :disabled="isRestarting"
          @click="restart"
        >
          {{ isRestarting ? "Restarting…" : "New version: restart" }}
        </button>
        <a v-if="isAdmin" :href="`#/${HOME}`" :aria-current="current.app === HOME ? 'page' : undefined">
          Administration
          <span v-if="waitingCount > 0" class="badge" :title="`${waitingCount} waiting for approval`">{{ waitingCount }}</span>
        </a>
      </nav>

      <iframe
        v-for="{ id, url } in opened"
        v-show="id === current.app"
        :key="id"
        :ref="(frame) => keepFrame(id, frame)"
        :src="url"
        :title="apps?.find((other) => other.id === id)?.title"
        allow="microphone; camera; fullscreen; clipboard-write; autoplay"
        @load="onLoad(id)"
      />
      <AdminView v-if="current.app === HOME" :path="current.path" />
      <p v-else-if="apps && !app" class="dim empty">
        {{ current.app ? "This app is not here, or has been turned off." : "No plugin has a web app." }}
      </p>
    </div>
  </ApprovalGate>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
}
nav {
  display: flex;
  align-items: center;
  gap: 0.2rem;
  padding: 0.3rem 0.8rem;
  overflow-x: auto;
  white-space: nowrap;
  background: var(--panel);
  border-bottom: 1px solid var(--line);
}
nav a {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.25rem 0.65rem;
  border-radius: 0.45rem;
  color: inherit;
  text-decoration: none;
}
nav a:hover {
  background: var(--back);
}
nav a[aria-current] {
  color: var(--accent);
  background: var(--accent-back);
}
.logo {
  margin-right: 0.6rem;
  padding-left: 0.2rem;
  font-weight: 600;
}
.logo svg {
  color: var(--accent);
}
nav img {
  border-radius: 0.25rem;
}
.space {
  flex: 1;
}
.status {
  color: var(--warn);
  font-size: 0.85rem;
}
.update {
  padding-block: 0.15rem;
  border-color: var(--warn);
  color: var(--warn);
}
.badge {
  padding: 0 0.45rem;
  border-radius: 1rem;
  background: var(--warn);
  color: var(--panel);
  font-size: 0.78rem;
}
iframe {
  flex: 1;
  width: 100%;
  min-height: 0;
  border: 0;
}
.empty {
  padding: 2rem;
}
@media (max-width: 40rem) {
  .logo span {
    display: none;
  }
}
</style>
