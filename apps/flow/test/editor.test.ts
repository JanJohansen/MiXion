import { expect, test } from "bun:test";
import { applyPatch, type Json, type PortType, TypeRegistry } from "@mixion/core";
import ai from "@mixion/node-types-ai";
import logic from "@mixion/node-types-logic";
import math from "@mixion/node-types-math";
import time from "@mixion/node-types-time";
import { newId } from "@mixion/ui/text";
import { type FlowContent, linkTypesOf, type Surroundings, typeOfNode } from "../shared/flow";
import {
  addNode,
  anchor,
  compareCategories,
  connect,
  controlsOf,
  detailsOf,
  formatRemaining,
  groupRowsOf,
  hintOf,
  heightOf,
  isDeployed,
  isLargeType,
  isLargeValue,
  isShownSetting,
  linkedPorts,
  newerType,
  newestOnly,
  newKey,
  obstacle,
  portsOf,
  portsOfGroups,
  portsOfRows,
  removeItems,
  rowsOf,
  showDetails,
  showSetting,
  sizeOf,
  symbolOf,
  withPosition,
  updateNodes,
  versionText,
} from "../web/logic";

const types = new TypeRegistry();
for (const { type } of [...ai, ...logic, ...time]) types.define(type);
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

test("a new link replaces the old one, unless the input can have several", () => {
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

test("what an object is made of is not an input of its node, unless it is linked", () => {
  const board = { nodes: { board: { object: "lamp" }, not: { create: "logic.Not@1" } }, links: {} };
  const place = { ...around, typeOfObject: () => "Dashboard@1" };
  expect(portsOf("board", board, place).to).toEqual([]);
  const linked = { ...board, links: { l: { from: "not.output", to: "board.content" } } };
  expect(portsOf("board", linked, place).to.map(({ name }) => name)).toEqual(["content"]);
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

test("the palette has the built-in groups first, and then the others by name", () => {
  const groups = Object.groupBy([...logic, ...math, ...time], ({ category }) => category);
  expect(Object.keys(groups).sort(compareCategories)).toEqual(["Logic", "Values", "Events", "Time", "Display"]);
  expect(groups.Logic!.map(({ label }) => label).sort()).toEqual(["And", "Compare", "Equals", "Not", "Or", "Select"]);
  expect(["Voice", "Time", "AI", "Logic"].sort(compareCategories)).toEqual(["Logic", "Time", "AI", "Voice"]);
});

test("the ports of a function can be changed in a form", () => {
  const ports = { a: "number", b: { type: "number", default: 1 }, c: "Lamp@1" };
  expect(rowsOf(ports).map(({ kind }) => kind)).toEqual(["number", "other", "other"]);
  expect(portsOfRows(rowsOf(ports))).toEqual(ports);
  expect(portsOfRows([{ name: " x ", kind: "string" }, { name: "", kind: "number" }])).toEqual({ x: "string" });
  expect(portsOfRows([{ name: "x", kind: "string" }, { name: "x", kind: "number" }])).toContain('"x"');
});

test("an event is added to an input, and does not replace what it follows", () => {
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

test("details are left out of a node until somebody asks for them, or has linked them", () => {
  const start: FlowContent = { nodes: { chat: { create: "Harness@1" } }, links: {} };
  const type = around.type("Harness@1")!;
  const names = (flow: FlowContent) => {
    const { from, to } = portsOf("chat", flow, around);
    return [...to, ...from].map(({ name }) => name).join(" ");
  };
  const change = (flow: FlowContent, ports: string[], isShown: boolean) =>
    applyPatch(flow as Json, showDetails(flow, "chat", ports, isShown) as Json) as FlowContent;
  expect(names(start)).toBe("agent send status answer writing answered");
  const one = change(start, ["outs.speed", "calls.stop"], true);
  expect(names(one)).toBe("agent send stop status answer writing speed answered");
  expect(isDeployed(one, start)).toBe(true);
  const all = change(one, detailsOf("chat", one, type).map(({ port }) => port), true);
  expect(names(all)).toBe(
    "agent send stop reply retry status error answer writing currentSession partial requests queued speed part answered",
  );
  expect(change(one, ["outs.speed", "calls.stop"], false)).toEqual(start);

  const linked = { ...start, links: { l1: { from: "chat.error", to: "log.input" }, l2: { from: "x.y", to: "chat.retry" } } };
  expect(names(linked)).toBe("agent send retry status error answer writing answered");
  expect(sizeOf("chat", linked, around).height).toBeGreaterThan(heightOf(portsOf("chat", linked, around)));
});

test("controls have room on the node", () => {
  const nodes = {
    text: { create: "logic.TextBox@1" }, show: { create: "logic.Show@1" }, log: { create: "logic.Log@1" },
    timer: { create: "time.Timer@1" }, not: { create: "logic.Not@1" },
  };
  const of = (id: keyof typeof nodes) => controlsOf(around.type(nodes[id].create));
  const portsIn = ({ buttons, others }: ReturnType<typeof controlsOf>) => [...others, ...buttons].map(({ port, kind }) => `${port} ${kind}`);
  expect(portsIn(of("text"))).toEqual(["calls.enter form"]);
  expect(portsIn(of("show"))).toEqual(["outs.output out"]);
  expect(portsIn(of("log"))).toEqual(["ins.input log"]);
  expect(portsIn(of("timer"))).toEqual(["outs.endsAt out", "calls.start button", "calls.stop button"]);
  expect(portsIn(of("not"))).toEqual([]);
  const flow: FlowContent = { nodes, links: {} };
  const size = (id: string) => sizeOf(id, flow, around);
  expect(size("not")).toEqual({ width: 220, height: heightOf(portsOf("not", flow, around)) });
  expect(size("show").width).toBe(320);
  // What a plugin shows is below the rest.
  const withArea = { ...around, areaOf: (type: string) => (type === "logic.Not@1" ? { height: 100, width: 400 } : undefined) };
  expect(sizeOf("not", flow, withArea)).toEqual({ width: 400, height: size("not").height + 112 });
  expect(sizeOf("show", flow, withArea)).toEqual(size("show"));
  // Somebody can give it another size. It is never too small for what it shows.
  const sized = (layout: FlowContent["layout"], at = around) => (id: string) => sizeOf(id, { ...flow, layout }, at);
  const { height } = size("show");
  expect(sized({ show: [0, 0, 500, height + 90] })("show")).toEqual({ width: 500, height: height + 90 });
  expect(sized({ show: [0, 0, 10, 10] })("show")).toEqual({ width: 220, height });
  expect(sized({ not: [0, 0, 170, 900] })("not")).toEqual({ width: 170, height: size("not").height }); // Nothing can use more.
  expect(sized({ not: [0, 0, 170, 900] }, withArea)("not")).toEqual({ width: 400, height: 900 });
  expect(withPosition({ layout: { show: [0, 0, 500, 300] } }, "show", { x: 10, y: 20 })).toEqual([10, 20, 500, 300]);
  // Its ports are on its sides, and the next node is put below it.
  expect(anchor(portsOf("show", flow, around), "output", "from", 320).x).toBe(320);
  const { change } = addNode({ nodes: { show: nodes.show }, layout: { show: [0, 0] } }, nodes.not, "Not", { x: 300, y: 0 }, around);
  expect((Object.values(change.layout!)[0] as number[])[1]).toBeGreaterThan(size("show").height);
  expect([900, 59_100, 65_000, 3_725_000].map(formatRemaining)).toEqual(["1 s", "1:00", "1:05", "1:02:05"]);
});

test("a port says what it is for, and what fits it", () => {
  const type = types.get("time.OffDelay@1");
  expect(hintOf(type, "ins.seconds")).toBe("How long it stays on after the input has been turned off\nseconds: state input, number 0–2000000 s");
  expect(hintOf(types.get("time.Timer@1"), "events.finished")).toEndWith("finished: event output");
  expect(hintOf(types.get("logic.TextBox@1"), "calls.enter")).toEndWith("enter: call input, { text: string } → nothing");
  expect(hintOf(types.get("logic.Text@1"), "calls.send")).toEndWith("Send: call input, nothing → { text?: string }");
  expect(hintOf(types.get("ai.Tool@2"), "callers.run")).toEndWith("run: call output, { text: string } → { text?: string }");
  expect(hintOf(types.get("logic.And@1"), "ins.input")).toEndWith("input: state input that combines several outputs, boolean");
  // A device that is not known, and a port that its type does not have.
  expect([hintOf(undefined, ""), hintOf(type, "ins.gone"), hintOf(type, "name.x")]).toEqual(["", "", ""]);
});

test("a port tells the type that the links have decided", () => {
  const content: FlowContent = { nodes: { lamp: { object: "lamp" }, select: { create: "logic.Select@1" }, send: { create: "logic.Send@1" } }, links: {} };
  const hint = (node: string, port: string, flow = content) => {
    const type = typeOfNode(flow.nodes![node]!, around)!;
    return hintOf(type, port, linkTypesOf(flow, around).typeOf({ object: node, type, port }));
  };
  expect(hint("select", "ins.no")).toEndWith("no: state input, $T, decided by links");
  expect(hint("send", "calls.send")).toEndWith("Send: call input");
  const linked = { ...content, links: { a: { from: "lamp.on", to: "select.yes" }, b: { from: "select.output", to: "send.value" } } };
  expect(hint("select", "ins.no", linked)).toEndWith("no: state input, boolean");
  expect(hint("send", "events.sent", linked)).toEndWith("sent: event output, { value: boolean }");
});

test("a large value is one that is long, or is of a type that often is", () => {
  expect([null, 7, "short", { a: 1 }].some(isLargeValue)).toBe(false);
  expect(["x".repeat(2000), Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`k${i}`, i]))].every(isLargeValue)).toBe(true);
  expect(["list", "map", "struct", "string", "any"].map((type) => isLargeType({ type } as PortType))).toEqual([true, true, false, false, false]);
});

test("an input has the colour of its links, unless they are of different kinds", () => {
  const content: FlowContent = {
    nodes: { lamp: { object: "lamp" }, not: { create: "logic.Not@1" }, send: { create: "logic.Send@1" }, start: { create: "logic.Start@1" }, ghost: { object: "gone" } },
    links: {
      a: { from: "start.started", to: "send.send" },
      b: { from: "send.sent", to: "lamp.on" },
      c: { from: "lamp.on", to: "not.input" },
      d: { from: "ghost.x", to: "lamp.brightness" },
    },
  };
  const kinds = Object.fromEntries(linkedPorts(content, around));
  expect(kinds).toMatchObject({ "from start.started": "event", "to send.send": "event", "to lamp.on": "event", "to not.input": "state" });
  expect(Object.keys(kinds)).toContain("to lamp.brightness");
  expect([kinds["from ghost.x"], kinds["to lamp.brightness"]]).toEqual([undefined, undefined]);
  // It also follows a state, so it keeps its own colour, in any order.
  for (const links of [{ ...content.links, e: { from: "not.output", to: "lamp.on" } }, { e: { from: "not.output", to: "lamp.on" }, ...content.links }]) {
    expect(linkedPorts({ ...content, links }, around).get("to lamp.on")).toBe("state");
  }
  expect(linkedPorts(content, around).has("to not.output")).toBe(false);
});

test("the symbol of an input has a tip if it accepts events", () => {
  const place = (create: string, port: string) => {
    const { from, to } = portsOf("x", { nodes: { x: { create } } }, around);
    return [...from, ...to].find((found) => found.port === port)!;
  };
  const input = symbolOf("to", place("logic.Not@1", "ins.input"));
  const combining = symbolOf("to", place("logic.And@1", "ins.input"));
  const call = symbolOf("to", place("logic.Send@1", "calls.send"));
  const caller = symbolOf("from", place("ai.Tool@2", "callers.run"));
  const event = symbolOf("from", place("logic.Send@1", "events.sent"));
  const stream = symbolOf("to", place("TextToSpeech@1", "ins.text"));
  expect(new Set([input, combining, call, caller, event, stream]).size).toBe(6);
  for (const tipped of [input, call]) expect(tipped).toContain("L-10 0z");
  expect(caller).not.toContain("-10");
  // An output is never set, so a state output is the same circle. So is a port that nobody knows.
  expect(symbolOf("from", place("logic.Not@1", "outs.output"))).toBe(combining);
  expect(symbolOf("to", { name: "x", port: "" })).toBe(combining);
});

test("ports of functions keep their descriptions, and can get new ones", () => {
  const ports = {
    a: { type: "number", description: "Degrees" },
    b: { type: "number", min: 0, description: "Speed" },
    c: { type: "enum", options: ["x"] },
  };
  const rows = rowsOf(ports);
  expect(rows.map(({ kind, description }) => [kind, description])).toEqual([["number", "Degrees"], ["other", "Speed"], ["other", undefined]]);
  expect(portsOfRows(rows)).toEqual(ports);
  rows[0]!.description = " ";
  rows[2]!.description = "Which";
  expect(portsOfRows(rows)).toEqual({ ...ports, a: "number", c: { ...ports.c, description: "Which" } });
  const [done] = groupRowsOf({ done: { label: "Done" } }, "data");
  expect(portsOfGroups([{ ...done!, description: "It is over" }], "data")).toEqual({ done: { label: "Done", description: "It is over" } });
});

test("calls and events can have any number of named values", () => {
  const events = { done: {}, off: { data: { after: "number", reason: { type: "enum", options: ["a"] } } } };
  const rows = groupRowsOf(events, "data");
  expect(rows.map(({ values }) => values.map(({ kind }) => kind))).toEqual([[], ["number", "other"]]);
  expect(portsOfGroups(rows, "data")).toEqual(events);
  const described = { fade: { description: "Slowly", args: { level: "number", seconds: "number" } } };
  expect(portsOfGroups(groupRowsOf(described, "args"), "args")).toEqual(described);

  const row = (name: string, ...values: string[]) => {
    return { name, values: values.map((value) => ({ name: value, kind: "number" })), results: [], others: {} };
  };
  expect(portsOfGroups([row(" x ", "a", ""), row("", "b")], "args")).toEqual({ x: { args: { a: "number" } } });
  expect(portsOfGroups([row("x"), row("x")], "args")).toContain('"x"');
  expect(portsOfGroups([row("x", "a", "a")], "args")).toBe('x: There are two with the name "a"');
});

test("a call has a result and a time limit, and a call output only a result", () => {
  const calls = { tell: { args: { text: "string" }, result: { text: { type: "string", default: "" }, ms: "number" }, seconds: 60 }, reset: {} };
  const rows = groupRowsOf(calls, "args");
  expect(rows[0]).toMatchObject({ seconds: 60, results: [{ name: "text", kind: "other" }, { name: "ms", kind: "number" }] });
  expect(portsOfGroups(rows, "args")).toEqual(calls);
  // Without a time, it has the usual one.
  rows[0]!.seconds = "";
  rows[0]!.results = [{ name: "a", kind: "string" }];
  expect(portsOfGroups(rows, "args")).toEqual({ tell: { args: { text: "string" }, result: { a: "string" } }, reset: {} });
  rows[0]!.results.push({ name: "a", kind: "number" });
  expect(portsOfGroups(rows, "args")).toBe('tell: There are two with the name "a"');
});

test("a call output has one link, and a new one replaces it", () => {
  const nodes = { tool: { create: "ai.Tool@2" }, a: { create: "logic.Text@1" }, b: { create: "logic.Text@1" }, not: { create: "logic.Not@1" } };
  const content: FlowContent = { nodes, links: { l1: { from: "tool.run", to: "a.send" }, l2: { from: "tool.used", to: "b.send" } } };
  expect(obstacle(content, "tool.run", "b.send", around)).toBeNull();
  expect(connect(content, "tool.run", "b.send", around)).toEqual({ links: { l1: null, l3: { from: "tool.run", to: "b.send" } } });
  expect(obstacle(content, "tool.run", "not.input", around)).toContain("an input cannot return a result");
  expect(portsOf("tool", content, around).from.map(({ port }) => port)).toEqual(["events.used", "callers.run"]);
  // A call input that both events and calls are linked to has its own colour.
  const linked = linkedPorts({ ...content, links: { ...content.links, l3: { from: "tool.used", to: "a.send" } } }, around);
  expect([linked.get("from tool.run"), linked.get("to a.send"), linked.get("to b.send")]).toEqual(["call", "call", "event"]);
});

test("nodes keep their version until somebody updates them", () => {
  const types = new TypeRegistry();
  const define = (version: number, ins: object) =>
    types.define({ name: "x.Sum", version, ins, outs: { output: "number" } } as never).type;
  define(1, { a: "number", b: "number" });
  const newest = define(3, { a: "number", b: "boolean", c: "number" });
  const offers = [{ type: "x.Sum@1" }, { type: "x.Sum@3" }, { type: "x.Summary@9" }];
  expect(newerType("x.Sum@1", offers)).toBe("x.Sum@3");
  expect(newerType("x.Sum@2", offers)).toBe("x.Sum@3");
  for (const type of ["x.Sum@3", "x.Sum@4", "x.Other@1"]) expect(newerType(type, offers)).toBeUndefined();
  expect(versionText("x.Sum@3")).toBe("x.Sum v3");

  const flow: FlowContent = {
    nodes: {
      one: { create: "x.Sum@1", ins: { a: 1, b: 2 }, name: "One" },
      two: { create: "x.Sum@2" },
      three: { create: "x.Sum@3", ins: { b: true } },
      later: { create: "x.Sum@4" },
      other: { create: "x.Summary@1" },
      lamp: { object: "lamp" },
    },
  };
  const update = (only?: string) => {
    const change = updateNodes(flow, newest, only);
    return change && (applyPatch(flow as Json, change as Json) as FlowContent).nodes;
  };
  // The setting of b does not fit any more.
  const one = { create: "x.Sum@3", ins: { a: 1 }, name: "One" };
  expect(update("one")).toEqual({ ...flow.nodes, one });
  expect(update()).toEqual({ ...flow.nodes, one, two: { create: "x.Sum@3" } });
  for (const id of ["three", "later", "other", "lamp"]) expect(update(id)).toBeNull();
});
