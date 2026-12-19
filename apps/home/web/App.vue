<script setup lang="ts">
// The icons of all web apps, and the chosen one in a frame beside them. An app that has been opened
// stays open while others are shown, so nothing in it is lost.
import { ApprovalGate, useStatus } from "@mixion/sdk/vue";
import { firstApp, hasSound, isSideKey, toggleSideIn } from "@mixion/ui/frame";
import Icon from "@mixion/ui/Icon.vue";
import { computed, ref, watch, watchEffect } from "vue";
import { type Address, addressIn, hashOf, HOME, isSameAddress, parseAddress, SETTINGS, urlInFrame } from "./address";
import { useRestart } from "./restart";
import { useStore } from "./store";
import TalkCorner from "./TalkCorner.vue";
import { isUntrusted } from "./trust";
import AdminView from "./views/AdminView.vue";

const { apps, isAdmin, needsRestart, sound, waitingCount } = useStore();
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

// --- Frames ---

/** The apps that have been opened, with the address that each of them started with. */
const opened = ref<{ id: string; url: string }[]>([]);
const frames = new Map<string, HTMLIFrameElement>();
const keepFrame = (id: string, frame: unknown) => {
  if (frame) frames.set(id, frame as HTMLIFrameElement);
  else frames.delete(id);
};
const shownIn = (id: string) => addressIn(frames.get(id)?.contentWindow?.location.href ?? "", location.origin);

/** Choosing what is shown already shows or hides its side bar. */
function choose(event: MouseEvent, isShown: boolean): void {
  if (!isShown || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  toggleSideIn(current.value.app === HOME ? window : frames.get(current.value.app)?.contentWindow);
}
// When the keyboard is in this page, and not in the app. Administration hears it by itself.
window.addEventListener("keydown", (event) => {
  if (!isSideKey(event) || current.value.app === HOME) return;
  event.preventDefault();
  toggleSideIn(frames.get(current.value.app)?.contentWindow);
});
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
      <button type="button" aria-label="Close" @click="needsCertificate = false"><Icon name="x" /></button>
    </p>
    <div class="rest">
      <ApprovalGate>
        <div class="page">
          <nav aria-label="Apps">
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
            </a>
            <span class="space" />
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
            </a>
            <a
              :href="`#/${HOME}${SETTINGS}`"
              :title="titleOf('Settings', isInSettings)"
              aria-label="Settings"
              :aria-current="isInSettings ? 'page' : undefined"
              @click="choose($event, isInSettings)"
            >
              <Icon name="gear-six" :filled="isInSettings" />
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

          <footer :class="{ quiet: !STATUS_TEXT[status] && !(isAdmin && needsRestart) }">
            <span v-if="STATUS_TEXT[status]" class="status" role="status">{{ STATUS_TEXT[status] }}</span>
            <span v-else class="online">Connected</span>
            <a v-if="waitingCount > 0" :href="`#/${HOME}/devices`">{{ waitingCount === 1 ? "1 device waits" : `${waitingCount} devices wait` }} for approval</a>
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
          </footer>
        </div>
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
  padding: 0.4rem 0.8rem;
  border-bottom: 1px solid var(--warn);
  background: var(--panel);
}
.certificate button {
  flex: none;
  border: 0;
  background: none;
  color: var(--dim);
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
  width: 3.2rem;
  padding: 0.35rem 0;
  overflow: hidden auto;
  background: var(--bar);
  border-right: 1px solid var(--line);
  scrollbar-width: none;
}
nav a {
  position: relative;
  display: grid;
  flex: none;
  place-items: center;
  height: 2.9rem;
  color: var(--dim);
  --icon: 1.55rem;
}
nav a:hover {
  color: var(--text);
}
nav a:focus-visible {
  outline-offset: -3px;
}
nav a[aria-current] {
  color: var(--accent);
}
nav a[aria-current]::before {
  content: "";
  position: absolute;
  inset: 0.55rem auto 0.55rem 0;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: var(--accent);
}
.letter {
  font-size: 1.2rem;
  font-weight: 600;
}
.space {
  flex: 1;
}
.badge {
  position: absolute;
  top: 0.25rem;
  right: 0.4rem;
  min-width: 1.1rem;
  padding: 0 0.25rem;
  border-radius: 1rem;
  background: var(--warn);
  color: var(--panel);
  font-size: 0.7rem;
  line-height: 1.1rem;
  text-align: center;
}
.content {
  position: relative;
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
  padding: 2rem;
}
footer {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  gap: 1.2rem;
  min-height: 1.6rem;
  padding: 0 0.8rem;
  background: var(--bar);
  border-top: 1px solid var(--line);
  color: var(--dim);
  font-size: 0.8rem;
}
.online::before {
  content: "";
  display: inline-block;
  width: 0.45rem;
  height: 0.45rem;
  margin-right: 0.45rem;
  border-radius: 50%;
  background: var(--good);
}
.status {
  color: var(--warn);
}
.update {
  margin: 0.15rem 0;
  padding-block: 0;
  border-color: var(--warn);
  color: var(--warn);
}
@media (max-width: 50rem) {
  .page {
    grid-template: minmax(0, 1fr) auto auto / minmax(0, 1fr);
  }
  .content {
    grid-row: 1;
  }
  footer {
    grid-row: 2;
  }
  footer.quiet {
    display: none;
  }
  nav {
    flex-direction: row;
    grid-row: 3;
    width: auto;
    padding: 0 0 env(safe-area-inset-bottom);
    overflow: auto hidden;
    border: 0;
    border-top: 1px solid var(--line);
  }
  nav a {
    flex: 1 0 2.9rem;
  }
  nav .space {
    display: none;
  }
  nav a[aria-current]::before {
    inset: 0 25% auto;
    width: auto;
    height: 3px;
    border-radius: 0 0 3px 3px;
  }
}
</style>
