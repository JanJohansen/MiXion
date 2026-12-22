// What all pages of MiXion in one browser have in common: light or dark, the side bar, and its audio (DESIGN 14.2).
// The apps are pages of their own in frames, so each of them hears about a change from the storage.

import { ref, type Ref, watch } from "vue";

export const THEMES = { system: "As this machine has it", light: "Light", dark: "Dark" } as const;
export type Theme = keyof typeof THEMES;

/** A value that is remembered in this browser, and is the same in all pages that are open. */
function shared<T>(key: string, read: (saved: unknown) => T): Ref<T> {
  const load = (): T => {
    try {
      return read(JSON.parse(localStorage.getItem(key) ?? "null"));
    } catch {
      return read(null);
    }
  };
  const value = ref(load()) as Ref<T>;
  watch(value, (value) => {
    const text = JSON.stringify(value);
    if (localStorage.getItem(key) !== text) localStorage.setItem(key, text);
  });
  window.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) value.value = load();
  });
  return value;
}

export const theme = shared<Theme>("mixion-theme", (saved) => (typeof saved === "string" && Object.hasOwn(THEMES, saved) ? (saved as Theme) : "system"));
watch(theme, (theme) => (document.documentElement.dataset.theme = theme), { immediate: true });

/** The app that is shown when the address does not tell. Empty for the first one. */
export const firstApp = shared<string>("mixion-first-app", (saved) => (typeof saved === "string" ? saved : ""));

// --- The microphone and the speaker, which the page around the apps shares (DESIGN 14.11) ---

const textOr = <T>(other: T) => (saved: unknown) => (typeof saved === "string" ? saved : other);
export const hasAudio = shared<boolean>("mixion-sound", (saved) => saved === true);
/** Empty until somebody has given it one. */
export const stationName = shared<string>("mixion-sound-name", textOr(""));
/** In percent. */
export const audioVolume = shared<number>("mixion-audio-volume", (saved) => (typeof saved === "number" ? Math.min(100, Math.max(0, saved)) : 100));
/** The id of an agent, empty for the flows that listen, or null if nobody has chosen. */
export const talksWith = shared<string | null>("mixion-talks-with", textOr(null));
/** Where all of it is chosen, for a link in an app. */
export const SETTINGS_URL = "/apps/home/#/home/settings";

// --- The side bar ---

const NARROWEST = 180;
const WIDEST = 560;
const NORMAL = 290;
export const fitWidth = (width: unknown): number =>
  typeof width === "number" && Number.isFinite(width) ? Math.round(Math.min(WIDEST, Math.max(NARROWEST, width))) : NORMAL;

export const sideWidth = shared<number>("mixion-side-width", fitWidth);
export const isSideHidden = shared<boolean>("mixion-side-hidden", (saved) => saved === true);

/** Whether dashboards are shown without the apps around them, such as on a tablet on a wall (DESIGN 14.16). */
export const isDashboardAlone = shared<boolean>("mixion-dashboard-alone", (saved) => saved === true);

/** Ctrl+B, as in other programs with a side bar. */
export const isSideKey = ({ key, ctrlKey, metaKey, altKey, shiftKey }: KeyboardEvent): boolean =>
  key.toLowerCase() === "b" && (ctrlKey || metaKey) && !altKey && !shiftKey;

/** Ctrl+K opens the quick-open command palette in the Host page (DESIGN 14.18). */
export const isPaletteKey = ({ key, ctrlKey, metaKey, altKey, shiftKey }: KeyboardEvent): boolean =>
  key.toLowerCase() === "k" && (ctrlKey || metaKey) && !altKey && !shiftKey;

/** The page around an app sends this to it, when its side bar should be shown or hidden. */
export const SIDE_EVENT = "mixion-side";
export const toggleSideIn = (page: Window | null | undefined): void => void page?.dispatchEvent(new Event(SIDE_EVENT));

/** An app inside a frame tells the Host page to open its command palette. */
export const PALETTE_EVENT = "mixion-palette";
export const openPaletteIn = (page: Window | null | undefined): void => void page?.dispatchEvent(new Event(PALETTE_EVENT));

/** An app asks the page around it to hide everything else, or to show it again (DESIGN 14.16). */
export const ALONE_EVENT = "mixion-alone";
export interface Alone {
  /** The page of the app that asks. */
  page: Window;
  isAlone: boolean;
}
export const setAloneIn = (around: Window, isAlone: boolean): void =>
  void around.dispatchEvent(new CustomEvent<Alone>(ALONE_EVENT, { detail: { page: window, isAlone } }));
