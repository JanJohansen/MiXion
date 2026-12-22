// Tiles by what they should show, without a page (DESIGN 14.16).

import { expect, test } from "bun:test";
import { type TypeDef, TypeRegistry } from "@mixion/core";
import { arrange, type Wish } from "../shared/arrange";
import type { Content } from "../shared/tiles";

const registry = new TypeRegistry();
const ROOM: TypeDef = { name: "acme.Room", version: 1, outs: { temperature: "number", humidity: "number", forecast: "string" } };
registry.define(ROOM);
registry.define({ name: "acme.Silent", version: 1, events: { rang: {} } });
const TYPES: Record<string, string> = { "a/lamp": "Lamp@1", "a/room": "acme.Room@1", "a/group": "Scenes@1", "a/house": "Agent@1", "a/silent": "acme.Silent@1" };
const typeOf = (id: string) => registry.get(TYPES[id] ?? "") ?? undefined;
const change = (content: Content, wishes: Record<string, Wish>, remove: string[] = []) => arrange(content, wishes, remove, typeOf);

const KITCHEN = change({}, {
  lamp: { object: "a/lamp" },
  scenes: { object: "a/group", name: "Light" },
  humidity: { object: "a/room", port: "humidity" },
  day: { graph: ["a/room#outs.temperature", "a/room#humidity"], hours: 48 },
  night: { forFlows: "button", name: "Good night" },
});

test("each tile fits what it shows, and gets a place", () => {
  expect(KITCHEN.tiles).toEqual({
    lamp: { kind: "object", object: "a/lamp" },
    scenes: { kind: "scenes", object: "a/group", name: "Light" },
    humidity: { kind: "value", object: "a/room", port: "outs.humidity" },
    day: { kind: "graph", ports: ["a/room#outs.temperature", "a/room#outs.humidity"], hours: 48 },
    night: { kind: "button", port: "events.goodNight", name: "Good night" },
  });
  expect(KITCHEN.grid).toEqual({ lamp: [0, 0, 3, 2], scenes: [3, 0, 6, 3], humidity: [9, 0, 3, 2], day: [0, 3, 6, 4], night: [0, 2, 3, 1] });
});

test("an agent is somebody to talk with", () => {
  expect(change({}, { talk: { object: "a/house" } }).tiles).toEqual({ talk: { kind: "talk", object: "a/house" } });
});

test("what is left out stays as it is", () => {
  const next = change(KITCHEN, { humidity: { name: "Damp" }, night: { name: "Sleep well" }, day: { hours: 6 } });
  expect(next.tiles!.humidity).toEqual({ kind: "value", object: "a/room", port: "outs.humidity", name: "Damp" });
  // A flow can be linked to the port, so it keeps its name.
  expect(next.tiles!.night).toEqual({ kind: "button", port: "events.goodNight", name: "Sleep well" });
  expect(next.tiles!.day).toMatchObject({ kind: "graph", hours: 6, ports: KITCHEN.tiles!.day!.ports });
  expect(next.grid).toEqual(KITCHEN.grid!);
  // Another value of the same object, and then all of it.
  const other = change(next, { humidity: { port: "outs.temperature" } });
  expect(other.tiles!.humidity).toMatchObject({ object: "a/room", port: "outs.temperature", name: "Damp" });
  expect(change(other, { humidity: { object: "a/lamp" } }).tiles!.humidity).toEqual({ kind: "object", object: "a/lamp", name: "Damp" });
});

test("a tile can be moved and removed, and the others make room", () => {
  const moved = change(KITCHEN, { lamp: { at: [0, 3] }, scenes: { size: [12, 3] } });
  expect(moved.grid!.scenes).toEqual([0, 0, 12, 3]);
  const without = change(KITCHEN, {}, ["scenes", "day"]);
  expect(Object.keys(without.tiles!)).toEqual(["lamp", "humidity", "night"]);
  expect(Object.keys(without.grid!).sort()).toEqual(["humidity", "lamp", "night"]);
  // Nothing outside the page, whatever was asked for.
  expect(change({}, { lamp: { object: "a/lamp", at: [40, 0], size: [99, 99] } }).grid).toEqual({ lamp: [0, 0, 12, 12] });
  expect(KITCHEN.grid!.lamp).toEqual([0, 0, 3, 2]);
});

test("in a free layout, new tiles come below the others, and stay where people put them", () => {
  const free: Content = { look: "free", tiles: { lamp: { kind: "object", object: "a/lamp" } }, grid: { lamp: [0, 0, 3, 2] }, free: { lamp: [40, 80, 300, 100] } };
  const next = change(free, { room: { object: "a/room" } });
  expect(next.free!.lamp).toEqual([40, 80, 300, 100]);
  expect(next.free!.room![1]).toBeGreaterThanOrEqual(180);
  expect(() => change(free, { lamp: { at: [0, 0] } })).toThrow("placed freely");
  expect(change(free, {}, ["lamp"])).toEqual({ look: "free", tiles: {}, grid: {}, free: {} });
});

test.each([
  ["nothing to show", { x: {} }, "must have an object"],
  ["two at once", { x: { object: "a/lamp", forFlows: "button" as const, name: "On" } }, "can only be one"],
  ["an object that is not there", { x: { object: "a/none" } }, 'there is no object "a/none"'],
  ["an output that is not there", { x: { object: "a/room", port: "wind" } }, "It has: temperature, humidity, forecast"],
  ["a text in a graph", { x: { graph: ["a/room#outs.forecast"] } }, "is a number. It has: temperature, humidity"],
  ["only events", { x: { object: "a/silent" } }, "nothing that a tile can show"],
  ["a button without a name", { x: { forFlows: "button" as const } }, "needs a name"],
  ["an odd id", { "a b": { object: "a/lamp" } }, "must be letters"],
])("it says what is wrong: %s", (_, wishes, message) => {
  expect(() => change({}, wishes as Record<string, Wish>)).toThrow(message);
});
test("it says when a tile to remove is not there", () => expect(() => change({}, {}, ["x"])).toThrow('no tile "x"'));
