// Which panels are open, which each browser remembers for itself: a tablet on a wall and a computer can differ.

import { ref } from "vue";

export function useOpenPanels(dashboard: string) {
  const key = `mixion-open-panels:${dashboard}`;
  const read = (): string[] => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
      return Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : [];
    } catch {
      return []; // It was damaged.
    }
  };
  const open = ref(read());
  return {
    isOpen: (id: string) => open.value.includes(id),
    toggle(id: string) {
      open.value = open.value.includes(id) ? open.value.filter((other) => other !== id) : [...open.value, id];
      localStorage.setItem(key, JSON.stringify(open.value));
    },
  };
}
