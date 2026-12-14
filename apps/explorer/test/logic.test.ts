import { expect, test } from "bun:test";
import {
  checkValue,
  type LinkInfo,
  parsePortType,
  TypeRegistry,
} from "@mixion/core";
import { describeType, groupByDevice, initialValue, matchesText } from "@mixion/ui/text";
import { candidates, isOpen, readChoices } from "../web/logic";
import { parseRoute, routeTo } from "../web/route";

test("only ports that fit are candidates for a link, and taken ones cannot be chosen", () => {
  const registry = new TypeRegistry();
  const { type: knob } = registry.define({
    name: "x.Knob",
    version: 1,
    outs: { value: "number", on: "boolean", sound: "audio" },
    events: { pressed: {} },
  });
  const lamp = registry.get("Lamp@1")!;
  const isA = (id: string, ancestor: string) => registry.isA(id, ancestor);
  const find = (port: string, links: LinkInfo[] = []) =>
    candidates(
      { object: "a/knob", type: knob, port },
      "b/lamp",
      lamp,
      new Map(links.map((link) => [link.to, [link]])),
      isA,
    ).map(({ port, obstacle }) => [port, obstacle]);
  expect(find("outs.value")).toEqual([["ins.brightness", null]]);
  expect(find("outs.on")).toEqual([["ins.on", null]]);
  const link = { from: "c/x#outs.on", to: "b/lamp#ins.on" } as LinkInfo;
  expect(find("outs.on", [link])).toEqual([["ins.on", "follows another value"]]);
  const event = { from: "c/x#events.pressed", to: "b/lamp#ins.on" } as LinkInfo;
  expect(find("outs.on", [event])).toEqual([["ins.on", null]]);
  expect(find("outs.on", [{ ...event, exclusive: true }])).toEqual([["ins.on", "has an exclusive link"]]);
  const own = { from: "a/knob#outs.on", to: "b/lamp#ins.on" } as LinkInfo;
  expect(find("outs.on", [own])).toEqual([["ins.on", "linked already"]]);

  const end = { object: "b/lamp", type: lamp, port: "ins.on" };
  expect(candidates(end, "a/knob", knob, new Map(), isA)).toEqual([
    { ref: "a/knob#outs.on", port: "outs.on", obstacle: null },
  ]);
});

test("a form begins with valid values", () => {
  for (const input of [
    "boolean",
    "time",
    "color",
    "string",
    { type: "integer", min: 5, max: 9 },
    { type: "number", max: -1 },
    { type: "enum", options: ["a", "b"] },
    { type: "struct", fields: { a: "number", b: { type: "list", items: "string" } } },
    { type: "map", items: "number" },
  ]) {
    const type = parsePortType(input);
    expect([input, checkValue(type, initialValue(type))]).toEqual([input, null]);
  }
});

test("types are described in words", () => {
  const describe = (input: unknown) => describeType(parsePortType(input));
  expect(describe({ type: "number", min: 0, max: 100, unit: "%" })).toBe("number 0–100 %");
  expect(describe({ type: "list", items: { type: "ref", of: "Lamp@1" } })).toBe(
    "list of reference to Lamp@1",
  );
  expect(describe({ type: "struct", fields: { a: "string", b: { type: "integer", default: 1 } } })).toBe(
    "{ a: string, b?: integer }",
  );
});

test("an address leads back to the same object", () => {
  for (const id of ["hub/hub", "a/b?d", "flow/logic.Delay@1", "x/æ%20", ""]) {
    expect(parseRoute(routeTo("object", id))).toEqual({ section: "object", id });
  }
  expect(parseRoute("#/nonsense/x").section).toBe("object");
  expect(parseRoute("#/type/%").id).toBe("");
});

test("objects are grouped by device, and can be searched", () => {
  const item = (id: string, name: string) => ({ descriptor: { id, name } });
  const groups = groupByDevice([item("b/1", "Z"), item("a/1", "B"), item("b/2", "A")]);
  expect(groups.map(({ device, items }) => [device, items.map((i) => i.descriptor.name)])).toEqual([
    ["a", ["B"]],
    ["b", ["A", "Z"]],
  ]);
  expect(matchesText("lamp kit", "Kitchen", "Lamp@1")).toBeTrue();
  expect(matchesText("lamp hall", "Kitchen", undefined)).toBeFalse();
});

test("a device with many objects is closed, until somebody opens it or looks for something", () => {
  const few = { device: "chat", items: Array(20).fill(0) };
  const many = { device: "house", items: Array(21).fill(0) };
  const about = { choices: {}, isSearching: false, selected: "" };
  expect([isOpen(few, about), isOpen(many, about)]).toEqual([true, false]);
  expect(isOpen(many, { ...about, isSearching: true })).toBeTrue();
  expect(isOpen(many, { ...about, selected: "house/lamp" })).toBeTrue();
  expect(isOpen(many, { ...about, selected: "house2/lamp" })).toBeFalse();
  // What somebody has chosen comes first.
  const choices = { chat: false, house: true };
  expect([isOpen(few, { ...about, choices }), isOpen(many, { ...about, choices })]).toEqual([false, true]);
  expect(isOpen(many, { ...about, choices: { house: false }, selected: "house/lamp" })).toBeFalse();

  expect(readChoices(JSON.stringify({ ...choices, odd: 3 }))).toEqual(choices);
  for (const saved of [null, "null", "{ broken", "7"]) expect(readChoices(saved)).toEqual({});
});
