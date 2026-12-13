import { expect, test } from "bun:test";
import { applyPatch, type Json, TypeRegistry } from "@mixion/core";
import logic from "@mixion/operators-logic";
import time from "@mixion/operators-time";
import { newId } from "@mixion/ui/text";
import type { FlowContent, Surroundings } from "../shared/flow";
import {
  addNode,
  connect,
  isDeployed,
  isShownSetting,
  newestOnly,
  newKey,
  obstacle,
  portsOf,
  portsOfRows,
  removeItems,
  rowsOf,
  showSetting,
} from "../web/logic";

const types = new TypeRegistry();
for (const { type } of [...logic, ...time]) types.define(type);
const around: Surroundings = {
  type: (id) => types.get(id),
  typeOfObject: (id) => (id === "lamp" ? "Lamp@1" : undefined),
  isOffered: () => true,
  isA: types.isA,
};
const flow: FlowContent = {
  nodes: {
    lamp: { object: "lamp" },
    not: { create: "logic.Not@1" },
    and: { create: "logic.And@1" },
    ghost: { object: "gone" },
    select: { create: "logic.Select@1" },
  },
  links: { l1: { from: "lamp.on", to: "not.input" }, l2: { from: "ghost.x", to: "and.input" } },
  layout: { lamp: [0, 0], not: [300, 0] },
};
const after = (change: object | null) => applyPatch(flow as Json, change as Json) as FlowContent;

test("a new node gets an id that can be read, and a free place", () => {
  const { id, change } = addNode(flow, { object: "x" }, "Lamp", { x: 4, y: 7 }, around);
  expect(id).toBe("lamp2");
  expect(change.layout).toEqual({ lamp2: [0, 180] }); // below the lamp, which has four rows
  expect(addNode(flow, { object: "x" }, "Lamp", { x: 604, y: 7 }, around).change.layout).toEqual({ lamp2: [600, 10] });
  expect(after(change).nodes!.lamp2).toEqual({ object: "x" });
  expect(newId("Stue lampe (gul) é", () => false)).toBe("stueLampeGulE");
  expect(newId("音", () => false)).toBe("node");
  expect(newKey("Hall light", (key) => key === "hall-light")).toBe("hall-light-2");
});

test("removing a node also removes its links", () => {
  const result = after(removeItems(flow, ["not"], []));
  expect(Object.keys(result.nodes!)).not.toContain("not");
  expect(Object.keys(result.links!)).toEqual(["l2"]);
  expect(result.layout).toEqual({ lamp: [0, 0] });
});

test("a new link replaces the old one, unless the in can have several", () => {
  expect(after(connect(flow, "and.output", "not.input", around)).links).toEqual({
    l2: { from: "ghost.x", to: "and.input" },
    l3: { from: "and.output", to: "not.input" },
  });
  expect(Object.keys(after(connect(flow, "not.output", "and.input", around)).links!)).toHaveLength(3);
  expect(connect(flow, "lamp.on", "not.input", around)).toBeNull();
});

test("the editor knows what can be linked", () => {
  expect(obstacle(flow, "lamp.on", "and.input", around)).toBeNull();
  expect(obstacle(flow, "lamp.brightness", "and.input", around)).toContain("number");
  expect(obstacle(flow, "ghost.x", "not.input", around)).toContain("not known");
  // A type that another link has decided, but not if that link is the one being replaced.
  const linked = after(connect(flow, "lamp.on", "select.yes", around));
  expect(obstacle(linked, "lamp.brightness", "select.no", around)).toContain("number");
  expect(obstacle(linked, "lamp.brightness", "select.yes", around)).toBeNull();
});

test("a device that is not known shows the ports that have links", () => {
  expect(portsOf("ghost", flow, around)).toEqual({ from: [{ name: "x", port: "" }], to: [] });
  expect(portsOf("lamp", flow, around).from.map(({ port }) => port)).toEqual([
    "outs.on",
    "outs.brightness",
    "events.overheated",
  ]);
});

test("moving a node does not need a deploy", () => {
  expect(isDeployed(flow, null)).toBeFalse();
  expect(isDeployed({ ...flow, layout: {} }, flow)).toBeTrue();
  expect(isDeployed({ ...flow, links: {} }, flow)).toBeFalse();
});

test("only the newest version of a type is for new nodes", () => {
  const offers = ["a.X@2", "a.X@10", "a.Y@1"].map((type) => ({ type }));
  expect(newestOnly(offers).map(({ type }) => type)).toEqual(["a.X@10", "a.Y@1"]);
});

test("the ports of a function can be changed in a form", () => {
  const ports = { a: "number", b: { type: "number", default: 1 }, c: "Lamp@1" };
  expect(rowsOf(ports).map(({ kind }) => kind)).toEqual(["number", "other", "other"]);
  expect(portsOfRows(rowsOf(ports))).toEqual(ports);
  expect(portsOfRows([{ name: " x ", kind: "string" }, { name: "", kind: "number" }])).toEqual({ x: "string" });
  expect(portsOfRows([{ name: "x", kind: "string" }, { name: "x", kind: "number" }])).toContain('"x"');
});

test("an event is added to an in, and does not replace what it follows", () => {
  const start: FlowContent = {
    nodes: { lamp: { object: "lamp" }, send: { create: "logic.Send@1" }, not: { create: "logic.Not@1" } },
    links: { l1: { from: "not.output", to: "lamp.on" } },
  };
  const add = (flow: FlowContent, from: string, to: string) =>
    applyPatch(flow as Json, connect(flow, from, to, around) as Json) as FlowContent;
  const both = add(start, "send.sent", "lamp.on");
  expect(Object.keys(both.links!)).toEqual(["l1", "l2"]);
  // Another value replaces the first one, and leaves the event.
  expect(Object.values(add(both, "lamp.on", "lamp.on").links!).map(({ from }) => from)).toEqual(["send.sent", "lamp.on"]);
});

test("settings are only inputs when somebody has chosen that, or has linked them", () => {
  const start: FlowContent = { nodes: { d: { create: "time.OffDelay@1" } }, links: {} };
  const names = (flow: FlowContent) => portsOf("d", flow, around).to.map(({ name }) => name);
  expect(names(start)).toEqual(["input"]);
  const shown = applyPatch(start as Json, showSetting(start, "d", "seconds", true) as Json) as FlowContent;
  expect(names(shown)).toEqual(["input", "seconds"]);
  expect(isDeployed(shown, start)).toBe(true); // It does nothing else.
  const hidden = applyPatch(shown as Json, showSetting(shown, "d", "seconds", false) as Json);
  expect(hidden).toEqual(start as Json);
  const linked = { ...start, links: { l1: { from: "lamp.brightness", to: "d.seconds" } } };
  expect(names(linked)).toEqual(["input", "seconds"]);
  expect(isShownSetting(linked, "d", "seconds")).toBe(true);
});
