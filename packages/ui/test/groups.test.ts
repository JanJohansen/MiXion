import { expect, test } from "bun:test";
import { groupObjects, isOpen, isOrder, readChoices } from "../src/groups";

const ids = (count: number, device: string) => Array.from({ length: count }, (_, i) => ({ id: `${device}/${i}` }));

test("a large group is closed, until somebody opens it or looks for something", () => {
  const few = { title: "chat", items: ids(20, "chat") };
  const many = { title: "house", items: ids(21, "house") };
  const about = { choices: {} };
  expect([isOpen(few, about), isOpen(many, about)]).toEqual([true, false]);
  expect(isOpen(many, { ...about, isSearching: true })).toBeTrue();
  expect(isOpen(many, { ...about, selected: "house/3" })).toBeTrue();
  expect(isOpen(many, { ...about, selected: "house2/3" })).toBeFalse();
  // What somebody has chosen comes first.
  const choices = { chat: false, house: true };
  expect([isOpen(few, { choices }), isOpen(many, { choices })]).toEqual([false, true]);
  expect(isOpen(many, { choices: { house: false }, selected: "house/3" })).toBeFalse();

  expect(readChoices(JSON.stringify({ ...choices, odd: 3 }))).toEqual(choices);
  for (const saved of [null, "null", "{ broken", "7"]) expect(readChoices(saved)).toEqual({});
});

test("objects can be sorted by plugin or by type", () => {
  const object = (id: string, name: string, type: string) => ({ descriptor: { id, name, type } });
  const all = [
    object("house/1", "Attic", "Switch@1"),
    object("house/2", "Cellar", "Lamp@1"),
    object("house/3", "Bath", "Lamp@1"),
    object("desk/1", "Desk", "Lamp@1"),
  ];
  const show = (order: Parameters<typeof groupObjects>[1]) =>
    groupObjects(all, order).map(({ title, items }) => `${title}: ${items.map(({ descriptor }) => descriptor.name).join(" ")}`);
  expect(show("name")).toEqual(["desk: Desk", "house: Attic Bath Cellar"]);
  expect(show("type")).toEqual(["desk: Desk", "house: Bath Cellar Attic"]);
  expect(show("byType")).toEqual(["Lamp@1: Bath Cellar Desk", "Switch@1: Attic"]);
  expect([isOrder("byType"), isOrder("toString"), isOrder(null)]).toEqual([true, false, false]);
});
