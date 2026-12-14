// Lists in groups that can be opened and closed, such as all objects by their plugin. A house with
// Home Assistant has hundreds of objects, and they must not hide the others.

import { computed, type Ref, ref } from "vue";
import { groupByDevice } from "./text";

/** A group with more than this is closed until somebody opens it. */
const MANY = 20;
export type Choices = Record<string, boolean>;

/** Whether a group is open. `choices` is what somebody has opened or closed. */
export function isOpen(
  { title, items }: { title: string; items: { id: string }[] },
  { choices, isSearching = false, selected = "" }: { choices: Choices; isSearching?: boolean; selected?: string },
): boolean {
  if (isSearching) return true; // What was found must be seen.
  if (Object.hasOwn(choices, title)) return choices[title]!;
  return items.length <= MANY || items.some(({ id }) => id === selected);
}

/** What was saved in this browser, if it makes sense. */
export function readChoices(saved: string | null): Choices {
  try {
    const all = Object.entries(JSON.parse(saved ?? "{}") ?? {});
    return Object.fromEntries(all.filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
  } catch {
    return {};
  }
}

/** What is open is remembered in this browser, by the name `key`. */
export function useOpenGroups<T extends { title: string; items: { id: string }[] }>(
  key: string,
  groups: Ref<T[]>,
  about: () => { isSearching: boolean; selected?: string },
) {
  const choices = ref(readChoices(localStorage.getItem(key)));
  const shown = computed(() =>
    groups.value.map((group) => ({ ...group, isOpen: isOpen(group, { choices: choices.value, ...about() }) })),
  );
  function choose(titles: string[], isOpen: boolean) {
    choices.value = { ...choices.value, ...Object.fromEntries(titles.map((title) => [title, isOpen])) };
    localStorage.setItem(key, JSON.stringify(choices.value));
  }
  const isAnyOpen = computed(() => shown.value.some(({ isOpen }) => isOpen));
  return {
    shown,
    isAnyOpen,
    toggle: (title: string, isOpen: boolean) => choose([title], isOpen),
    /** Closes all of them, or opens all if none is open. */
    toggleAll: () => choose(groups.value.map(({ title }) => title), !isAnyOpen.value),
  };
}

/** The first is what is used until somebody chooses. */
export const ORDERS = {
  name: "plugin, then name",
  type: "plugin, then type",
  byType: "type, then name",
} as const;
export type Order = keyof typeof ORDERS;
export const isOrder = (text: unknown): text is Order => typeof text === "string" && Object.hasOwn(ORDERS, text);

/** Objects by the device that owns them, or by their type. */
export function groupObjects<T extends { descriptor: { id: string; name: string; type: string } }>(
  objects: T[],
  order: Order,
): { title: string; items: (T & { id: string })[] }[] {
  const items = objects.map((object) => ({ ...object, id: object.descriptor.id }));
  if (order !== "byType") {
    const groups = groupByDevice(items).map(({ device, items }) => ({ title: device, items }));
    // They are sorted by name, and that is kept within a type.
    const byType = (a: T, b: T) => a.descriptor.type.localeCompare(b.descriptor.type);
    if (order === "type") for (const group of groups) group.items.sort(byType);
    return groups;
  }
  const types = new Map<string, (T & { id: string })[]>();
  for (const item of items) {
    const { type } = item.descriptor;
    types.set(type, [...(types.get(type) ?? []), item]);
  }
  return [...types]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([title, members]) => ({
      title,
      items: members.sort((a, b) => a.descriptor.name.localeCompare(b.descriptor.name)),
    }));
}
