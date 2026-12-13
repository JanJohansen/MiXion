import { expect, test } from "bun:test";
import {
  checkValue,
  type Descriptor,
  EVERYTHING,
  type LinkInfo,
  NOTHING,
  type Offer,
  parsePortType,
  TypeRegistry,
} from "@mixion/core";
import { describeType, groupByDevice, initialValue, matchesText } from "@mixion/ui/text";
import { candidates, contentsOf, describePermissions } from "../web/logic";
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

test("permissions are described in words", () => {
  expect(describePermissions(NOTHING)).toBe("nothing");
  expect(describePermissions({ ...NOTHING, share: ["Lamp", "x.*"], read: ["*"], control: ["*"] })).toBe(
    "share Lamp, x.*; read and control everything",
  );
  expect(describePermissions(EVERYTHING)).toBe(
    "share, read, control and create everything; record history; approve devices",
  );
});

test("the contents of a plugin are found by its name", () => {
  const plugins = { time: { parts: ["operators"] }, flow: { parts: ["server", "web"] }, radio: { parts: ["server"] } };
  const types = ["time.Delay@1", "timer.Other@1", "Flow@1", "function.Sum@1"];
  const all = {
    offers: types.map((type) => ({ id: `plugin-flow/${type}`, type }) as Offer),
    objects: [
      { id: "plugin-radio/one" },
      { id: "plugin-radio/two", internal: true },
      { id: "plugin-radio2/one" },
    ] as Descriptor[],
  };
  const namesOf = (id: string) => {
    const { nodes, offers, objects } = contentsOf(id, plugins as never, all);
    return [nodes.map(({ type }) => type), offers.map(({ type }) => type), objects.map(({ id }) => id)];
  };
  expect(namesOf("time")).toEqual([["time.Delay@1"], [], []]);
  expect(namesOf("flow")).toEqual([[], ["timer.Other@1", "Flow@1", "function.Sum@1"], []]);
  expect(namesOf("radio")).toEqual([[], [], ["plugin-radio/one"]]);
});
