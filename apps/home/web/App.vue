<script setup lang="ts">
// The icons of all web apps, and the chosen one in a frame beside them. An app that has been opened
// stays open while others are shown, so nothing in it is lost (DESIGN 14.2, 14.18).
import { ApprovalGate, useStatus } from "@mixion/sdk/vue";
import { type Alone, ALONE_EVENT, firstApp, hasSound, isPaletteKey, isSideKey, PALETTE_EVENT, theme, toggleSideIn } from "@mixion/ui/frame";
import Icon from "@mixion/ui/Icon.vue";
import { computed, onScopeDispose, ref, watch, watchEffect } from "vue";
import { type Address, addressIn, hashOf, HOME, isSameAddress, parseAddress, SETTINGS, urlInFrame } from "./address";
import CommandPalette from "./CommandPalette.vue";
import { useRestart } from "./restart";
import { useStore } from "./store";
import TalkCorner from "./TalkCorner.vue";
import { isUntrusted } from "./trust";
import AdminView from "./views/AdminView.vue";

const { apps, isAdmin, lists, needsRestart, sound, waitingCount } = useStore();
const { problem, isRestarting, restart } = useRestart();
const status = useStatus();
const STATUS_TEXT = { online: "", waiting: "", connecting: "Connecting…", offline: "No connection" };

const chosen = ref(parseAddress(location.hash));
window.addEventListener("hashchange", () => (chosen.value = parseAddress(location.hash)));
/** The one to begin with, if the address does not tell. */
const current = computed<Address>(() => {
  if (chosen.value.app) return chosen.value;
  const first = apps.value?.find(({ id }) => id === firstApp.value) ?? apps.value?.[0];
  return { app: first?.id ?? "", path: "" };
});
const app = computed(() => apps.value?.find(({ id }) => id === current.value.app));
const isInSettings = computed(() => current.value.app === HOME && current.value.path === SETTINGS);
const isInAdmin = computed(() => current.value.app === HOME && !isInSettings.value);
watchEffect(() => {
  const title = isInSettings.value ? "Settings" : isInAdmin.value ? "Administration" : app.value?.title;
  document.title = title ? `${title} – MiXion` : "MiXion";
});

const needsCertificate = ref(false);
void isUntrusted().then((is) => (needsCertificate.value = is));

// --- Theme quick toggle in status bar ---
const machineDark = matchMedia("(prefers-color-scheme: dark)");
const systemDark = ref(machineDark.matches);
const onMachineChange = () => (systemDark.value = machineDark.matches);
machineDark.addEventListener("change", onMachineChange);
onScopeDispose(() => machineDark.removeEventListener("change", onMachineChange));
const isDark = computed(() => (theme.value === "system" ? systemDark.value : theme.value === "dark"));
const toggleTheme = () => (theme.value = isDark.value ? "light" : "dark");

// --- Command palette (Ctrl+K) ---
const isPaletteOpen = ref(false);
const onPalette = () => (isPaletteOpen.value = !isPaletteOpen.value);
window.addEventListener(PALETTE_EVENT, onPalette);
onScopeDispose(() => window.removeEventListener(PALETTE_EVENT, onPalette));

// --- Frames ---

/** The apps that have been opened, with the address that each of them started with. */
const opened = ref<{ id: string; url: string }[]>([]);
const frames = new Map<string, HTMLIFrameElement>();
const keepFrame = (id: string, frame: unknown) => {
  if (frame) frames.set(id, frame as HTMLIFrameElement);
  else frames.delete(id);
};
const shownIn = (id: string) => addressIn(frames.get(id)?.contentWindow?.location.href ?? "", location.origin);

/** The app that is shown without the icons and the line at the bottom, since it has asked for that. */
const aloneApp = ref("");
const isAlone = computed(() => app.value !== undefined && app.value.id === aloneApp.value);
function onAlone(event: Event): void {
  const { page, isAlone } = (event as CustomEvent<Alone>).detail;
  const id = [...frames].find(([, frame]) => frame.contentWindow === page)?.[0];
  if (!id) return;
  if (isAlone) aloneApp.value = id;
  else if (aloneApp.value === id) aloneApp.value = "";
}
window.addEventListener(ALONE_EVENT, onAlone);
onScopeDispose(() => window.removeEventListener(ALONE_EVENT, onAlone));

/** Choosing what is shown already shows or hides its side bar. */
function choose(event: MouseEvent, isShown: boolean): void {
  if (!isShown || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  toggleSideIn(current.value.app === HOME ? window : frames.get(current.value.app)?.contentWindow);
}
// When the keyboard is in this page, and not in the app. Administration hears Ctrl+B by itself.
const onKeyDown = (event: KeyboardEvent) => {
  if (isPaletteKey(event)) {
    event.preventDefault();
    isPaletteOpen.value = !isPaletteOpen.value;
    return;
  }
  if (!isSideKey(event) || current.value.app === HOME) return;
  event.preventDefault();
  toggleSideIn(frames.get(current.value.app)?.contentWindow);
};
window.addEventListener("keydown", onKeyDown);
onScopeDispose(() => window.removeEventListener("keydown", onKeyDown));
const titleOf = (title: string, isShown: boolean) => (isShown ? `${title}: show or hide the side bar` : title);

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

/** A link to an app is shown in its frame here. `id` is the app that the link is in, if it is in one. */
function openLink(event: MouseEvent, id = ""): void {
  const link = (event.target as Element).closest?.("a");
  if (!link || event.defaultPrevented || event.button !== 0) return;
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || link.hasAttribute("download")) return;
  const target = addressIn(link.href, location.origin);
  if (!target || target.app === id) return;
  event.preventDefault();
  location.hash = hashOf(target);
}
window.addEventListener("click", sound.allow);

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
  page.document.addEventListener("click", (event) => openLink(event, id));
  page.document.addEventListener("click", sound.allow);
}
</script>

<template>
  <div class="all">
    <p v-if="needsCertificate" class="certificate" role="status">
      <span>
        This device does not trust MiXion's certificate, so it cannot tell MiXion from a stranger.
        <a href="/certificate">Install the certificate</a>
      </span>
      <button type="button" class="quiet icon-only" aria-label="Close" @click="needsCertificate = false"><Icon name="x" /></button>
    </p>
    <div class="rest">
      <ApprovalGate>
        <div class="page">
          <!-- Not removed, since the button to talk goes on listening. -->
          <nav v-show="!isAlone" aria-label="Apps">
            <span class="brand" aria-hidden="true" title="MiXion">MX</span>
            <a
              v-for="{ id, title, icon } in apps"
              :key="id"
              :href="`#/${id}`"
              :title="titleOf(title, id === current.app)"
              :aria-label="title"
              :aria-current="id === current.app ? 'page' : undefined"
              @click="choose($event, id === current.app)"
            >
              <Icon v-if="icon" :name="icon" :filled="id === current.app" />
              <span v-else class="letter" aria-hidden="true">{{ title.slice(0, 1).toUpperCase() }}</span>
              <span class="tip" aria-hidden="true">{{ title }}</span>
            </a>
            <span class="space" />
            <span class="sep" aria-hidden="true" />
            <TalkCorner v-if="hasSound" @click="openLink" />
            <a
              v-if="isAdmin"
              :href="`#/${HOME}`"
              :title="titleOf('Administration', isInAdmin)"
              aria-label="Administration"
              :aria-current="isInAdmin ? 'page' : undefined"
              @click="choose($event, isInAdmin)"
            >
              <Icon name="shield-check" :filled="isInAdmin" />
              <span v-if="waitingCount > 0" class="badge" :title="`${waitingCount} waiting for approval`">{{ waitingCount }}</span>
              <span class="tip" aria-hidden="true">Administration</span>
            </a>
            <a
              :href="`#/${HOME}${SETTINGS}`"
              :title="titleOf('Settings', isInSettings)"
              aria-label="Settings"
              :aria-current="isInSettings ? 'page' : undefined"
              @click="choose($event, isInSettings)"
            >
              <Icon name="gear-six" :filled="isInSettings" />
              <span class="tip" aria-hidden="true">Settings</span>
            </a>
          </nav>

          <div class="content">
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

          <footer v-show="!isAlone" :class="{ quiet: !STATUS_TEXT[status] && !(isAdmin && needsRestart) && waitingCount === 0 }">
            <span v-if="STATUS_TEXT[status]" class="status" role="status">{{ STATUS_TEXT[status] }}</span>
            <span v-else class="online">Connected</span>
            <span v-if="!STATUS_TEXT[status] && lists.objects.value.size > 0" class="counts mono">
              {{ lists.objects.value.size }} objects · {{ lists.links.value.size }} links
            </span>
            <a v-if="waitingCount > 0" :href="`#/${HOME}/clients`" class="waiting">
              {{ waitingCount === 1 ? "1 client waits" : `${waitingCount} clients wait` }} for approval
            </a>
            <span class="space" />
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
            <button type="button" class="sb-btn" title="Quick open (Ctrl+K)" @click="isPaletteOpen = true">
              <kbd>Ctrl+K</kbd> Quick open
            </button>
            <button type="button" class="sb-btn" title="Switch light or dark theme" @click="toggleTheme">
              <Icon :name="isDark ? 'moon' : 'sun'" />
              <span>{{ isDark ? "Dark" : "Light" }}</span>
            </button>
          </footer>
        </div>
        <CommandPalette :open="isPaletteOpen" @close="isPaletteOpen = false" />
      </ApprovalGate>
    </div>
  </div>
</template>

<style scoped>
.all {
  display: flex;
  flex-direction: column;
  height: 100dvh;
}
.rest {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
.certificate {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin: 0;
  padding: 0.35rem 0.75rem;
  border-bottom: 1px solid var(--warn);
  background: var(--bg-surface);
}
.page {
  display: grid;
  grid-template: minmax(0, 1fr) auto / auto minmax(0, 1fr);
  height: 100%;
  --workbench: 100%;
}
nav {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  width: 2.9rem;
  padding: 0.35rem 0;
  background: var(--bg-chrome);
  border-right: 1px solid var(--border-subtle);
  z-index: 10;
}
.brand {
  display: grid;
  place-items: center;
  width: 1.9rem;
  height: 1.9rem;
  margin-bottom: 0.35rem;
  border-radius: var(--radius-md);
  background: var(--accent-subtle);
  border: 1px solid var(--accent-border);
  color: var(--accent);
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: -0.04em;
  user-select: none;
}
.sep {
  width: 1.4rem;
  height: 1px;
  margin: 0.25rem 0;
  background: var(--border-subtle);
}
nav a {
  position: relative;
  display: grid;
  flex: none;
  place-items: center;
  width: 2.25rem;
  height: 2.25rem;
  border-radius: var(--radius-md);
  color: var(--text-muted);
  --icon: 1.2rem;
  transition: color 0.1s, background 0.1s;
}
nav a:hover {
  color: var(--text-primary);
  background: var(--bg-elevated);
  text-decoration: none;
}
nav a:focus-visible {
  outline-offset: -2px;
}
nav a[aria-current] {
  color: var(--text-primary);
  background: var(--bg-elevated);
}
nav a[aria-current]::before {
  content: "";
  position: absolute;
  left: -5px;
  top: 0.45rem;
  bottom: 0.45rem;
  width: 2.5px;
  border-radius: 0 2px 2px 0;
  background: var(--accent);
}
.tip {
  position: absolute;
  left: 2.75rem;
  padding: 0.22rem 0.5rem;
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  color: var(--text-primary);
  font-size: 0.72rem;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  transform: translateX(-3px);
  transition: opacity 0.08s ease 0s, transform 0.08s ease 0s;
  box-shadow: var(--shadow-pop);
  z-index: 30;
}
nav a:hover .tip {
  opacity: 1;
  transform: translateX(0);
  transition-delay: 0.25s;
}
.letter {
  font-size: 1rem;
  font-weight: 600;
}
.space {
  flex: 1;
}
.badge {
  position: absolute;
  top: 0.15rem;
  right: 0.15rem;
  min-width: 0.9rem;
  height: 0.9rem;
  padding: 0 0.2rem;
  border-radius: 99px;
  background: var(--warn);
  color: #0c0e12;
  font-size: 0.6rem;
  font-weight: 700;
  line-height: 0.9rem;
  text-align: center;
}
.content {
  position: relative;
  /* Also when the icons beside it are hidden. */
  grid-area: 1 / 2;
  min-width: 0;
  min-height: 0;
}
iframe {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}
.empty {
  padding: 1.5rem;
}
footer {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  gap: 0.85rem;
  height: 1.5rem;
  padding: 0 0.65rem;
  background: var(--bg-chrome);
  border-top: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  font-size: 0.7rem;
  user-select: none;
}
.online {
  color: var(--text-primary);
}
.online::before {
  content: "";
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-right: 0.35rem;
  border-radius: 50%;
  background: var(--good);
}
.counts {
  color: var(--text-muted);
}
.waiting {
  color: var(--warn);
}
.status {
  color: var(--warn);
}
.sb-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  height: 1.25rem;
  min-height: 0;
  padding: 0 0.35rem;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.7rem;
  font-weight: 400;
  --icon: 0.78rem;
}
.sb-btn:hover {
  background: var(--bg-elevated);
  color: var(--text-primary);
}
.sb-btn kbd {
  padding: 0 0.25rem;
  border-radius: 3px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  font-family: "JetBrains Mono", "Cascadia Code", ui-monospace, monospace;
  font-size: 0.62rem;
}
.update {
  height: 1.2rem;
  min-height: 0;
  padding: 0 0.45rem;
  border-color: var(--warn);
  background: var(--warn-subtle);
  color: var(--warn);
  font-size: 0.68rem;
}
/* Such as a phone that lies down. What scrolls cuts off the names beside the icons. */
@media (max-height: 30rem) {
  nav {
    overflow: hidden auto;
    scrollbar-width: none;
  }
  .brand,
  .tip {
    display: none;
  }
}
@media (max-width: 50rem) {
  .page {
    grid-template: minmax(0, 1fr) auto auto / minmax(0, 1fr);
  }
  .content {
    grid-area: 1 / 1;
  }
  footer {
    grid-row: 2;
  }
  footer.quiet,
  .counts,
  .sb-btn {
    display: none;
  }
  nav {
    flex-direction: row;
    grid-row: 3;
    gap: 0;
    width: auto;
    padding: 0.2rem 0 calc(0.2rem + env(safe-area-inset-bottom));
    overflow: auto hidden;
    border: 0;
    border-top: 1px solid var(--border-subtle);
  }
  .brand,
  .sep,
  .tip,
  nav .space {
    display: none;
  }
  nav a {
    flex: 1 0 2.75rem;
    height: 2.5rem;
    border-radius: 0;
  }
  nav a[aria-current] {
    background: transparent;
    color: var(--accent);
  }
  nav a[aria-current]::before {
    inset: -0.2rem 25% auto;
    width: auto;
    height: 2.5px;
    border-radius: 0 0 2px 2px;
  }
}
</style>
