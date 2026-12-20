import { afterAll, beforeAll, expect, test } from "bun:test";

// A browser, as far as this file needs it.
const stored = new Map<string, string>();
const listeners: ((event: { key: string | null }) => void)[] = [];
const root = { dataset: {} as Record<string, string> };
let frame: typeof import("../src/frame");
beforeAll(async () => {
  await import("vue"); // It looks for a document when it is loaded, and this one is not complete.
  Object.assign(globalThis, {
    localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, text: string) => void stored.set(key, text) },
    window: { addEventListener: (_: string, listener: (typeof listeners)[number]) => void listeners.push(listener) },
    document: { documentElement: root },
  });
  stored.set("mixion-theme", '"pink"');
  stored.set("mixion-side-width", "{ broken");
  frame = await import("../src/frame");
});
afterAll(() => {
  for (const name of ["localStorage", "window", "document"]) delete (globalThis as Record<string, unknown>)[name];
});
/** Another page has changed it. */
const changeElsewhere = (key: string, text: string) => {
  stored.set(key, text);
  for (const listener of listeners) listener({ key });
};

test("what was saved is only used if it makes sense", () => {
  expect(frame.theme.value).toBe("system");
  expect(frame.sideWidth.value).toBe(290);
  expect([20, 300.4, 9999, "300", null, Number.NaN].map(frame.fitWidth)).toEqual([180, 300, 560, 290, 290, 290]);
});

test("a choice counts in all pages of the browser", async () => {
  frame.theme.value = "dark";
  await Promise.resolve();
  expect(stored.get("mixion-theme")).toBe('"dark"');
  expect(root.dataset.theme).toBe("dark");
  changeElsewhere("mixion-theme", '"light"');
  changeElsewhere("mixion-side-hidden", "true");
  await Promise.resolve();
  expect([frame.theme.value, root.dataset.theme, frame.isSideHidden.value]).toEqual(["light", "light", true]);
});

test("Ctrl+B is for the side bar, and nothing else with it", () => {
  const press = (key: string, ...held: string[]) => {
    const isHeld = (name: string) => held.includes(name);
    return frame.isSideKey({ key, ctrlKey: isHeld("ctrl"), metaKey: isHeld("meta"), altKey: isHeld("alt"), shiftKey: isHeld("shift") } as KeyboardEvent);
  };
  expect([press("b", "ctrl"), press("B", "meta")]).toEqual([true, true]);
  expect([press("b"), press("b", "ctrl", "shift"), press("b", "ctrl", "alt"), press("c", "ctrl")]).toEqual([false, false, false, false]);
});

test("Ctrl+K is for the quick-open palette, and nothing else with it", () => {
  const press = (key: string, ...held: string[]) => {
    const isHeld = (name: string) => held.includes(name);
    return frame.isPaletteKey({ key, ctrlKey: isHeld("ctrl"), metaKey: isHeld("meta"), altKey: isHeld("alt"), shiftKey: isHeld("shift") } as KeyboardEvent);
  };
  expect([press("k", "ctrl"), press("K", "meta")]).toEqual([true, true]);
  expect([press("k"), press("k", "ctrl", "shift"), press("k", "ctrl", "alt"), press("b", "ctrl")]).toEqual([false, false, false, false]);
});
