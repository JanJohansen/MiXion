import { expect, test } from "bun:test";
import {
  checkValue,
  type LinkInfo,
  parsePortType,
  TypeRegistry,
} from "@mixion/core";
import { describeType, groupByClient, initialValue, matchesText } from "@mixion/ui/text";
import { candidates } from "../web/logic";
import { parseRoute, routeTo } from "../web/route";

test("only ports that fit are candidates for a link, and taken ones cannot be chosen", () => {
  const registry = new TypeRegistry();
  const { type: knob } = registry.define({
    name: "x.Knob",
    version: 1,
    outs: { value: "number", on: "boolean", audio: "audio" },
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

test("a call output is linked to one call", () => {
  const registry = new TypeRegistry();
  const define = (def: object) => registry.define({ version: 1, ...def } as never).type;
  const asker = define({ name: "acme.Asker", callers: { run: { args: { text: "string" }, result: { text: "string" } } } });
  const echo = define({ name: "acme.Echo", calls: { say: { args: { text: "string" }, result: { text: "string" } }, mute: {} }, ins: { text: "string" } });
  const find = (links = new Map<string, LinkInfo[]>()) => candidates({ object: "a/asker", type: asker, port: "callers.run" }, "b/echo", echo, links, registry.isA);
  expect(find()).toEqual([{ ref: "b/echo#calls.say", port: "calls.say", obstacle: null }]);
  const taken = new Map([["a/asker#callers.run", [{ from: "a/asker#callers.run", to: "c/echo#calls.say" } as LinkInfo]]]);
  expect(find(taken)[0]!.obstacle).toBe("the call output has a link");
  expect(candidates({ object: "b/echo", type: echo, port: "calls.say" }, "a/asker", asker, new Map(), registry.isA)).toHaveLength(1);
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

test("objects are grouped by client, and can be searched", () => {
  const item = (id: string, name: string) => ({ descriptor: { id, name } });
  const groups = groupByClient([item("b/1", "Z"), item("a/1", "B"), item("b/2", "A")]);
  expect(groups.map(({ client, items }) => [client, items.map((i) => i.descriptor.name)])).toEqual([
    ["a", ["B"]],
    ["b", ["A", "Z"]],
  ]);
  expect(matchesText("lamp kit", "Kitchen", "Lamp@1")).toBeTrue();
  expect(matchesText("lamp hall", "Kitchen", undefined)).toBeFalse();
});
