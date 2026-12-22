import { expect, test } from "bun:test";
import { LinkTypes, type PortRef, TypeRegistry } from "@mixion/core";
import { explainRefusal, portKind } from "../shared/refusals";

const types = new TypeRegistry();
const define = (name: string, definition: object) => types.define({ name, version: 1, ...definition } as never).type;
const source = define("test.Source", {
  outs: { number: "number", celsius: { type: "number", unit: "°C" }, any: "any", list: { type: "list", items: "number" }, audio: "audio" },
  callers: { ask: { args: { text: "string" }, result: { text: "string" } } },
  events: { pressed: {}, turned: { data: { by: "number", at: "time" } }, dialed: { data: { by: "number" } } },
});
const target = define("test.Target", {
  ins: {
    boolean: "boolean",
    percent: { type: "number", unit: "%" },
    string: "string",
    color: "color",
    any: "any",
    all: { type: "boolean", multi: true },
    text: "text",
  },
  calls: { toggle: {}, move: { args: { to: "number" } }, send: { args: { text: "string" } }, tell: { result: { text: "string" } } },
});

/** Each row is a link that `LinkTypes` refuses, why, and what to do instead. */
const REFUSED: [from: string, to: string, why: string, instead: string][] = [
  ["outs.number", "calls.toggle", "a state has no such moment", "node On change"],
  ["outs.audio", "calls.toggle", "a stream goes on", "Use an event"],
  ["outs.audio", "ins.boolean", "no current value", "Use a state or an event"],
  ["outs.audio", "ins.any", "no current value", "Use a state or an event"],
  ["outs.number", "ins.text", "continuous sequence", "Use a call"],
  ["events.dialed", "ins.text", "continuous sequence", "Use a call"],
  ["events.pressed", "ins.boolean", "the event has none", "node Send"],
  ["events.turned", "ins.any", "the event has several", "node Send"],
  ["events.dialed", "ins.boolean", "number cannot be used as boolean", "node Send"],
  // Send would not help here, so the reason is another one.
  ["events.pressed", "ins.all", "already over", "holds the state"],
  ["events.dialed", "ins.all", "already over", "holds the state"],
  ["outs.number", "ins.boolean", "number cannot be used as boolean", "Compare or Convert"],
  ["outs.any", "ins.string", "any cannot be used as string", "node Convert"],
  ["outs.celsius", "ins.percent", "the units differ", "node Scale"],
  ["outs.list", "ins.color", "list cannot be used as color", "a function"],
  ["outs.audio", "ins.text", "audio cannot be used as text", "same stream type"],
  ["events.pressed", "calls.move", "to is required", "a script"],
  ["events.pressed", "calls.send", "text is required", "node Text"],
  ["callers.ask", "ins.string", "an input cannot return a result", "to a call"],
  ["callers.ask", "calls.move", "to is required", "a script between them, which makes the other call"],
  ["callers.ask", "calls.send", "result.text is required", "a script between them, which returns the values"],
  ["outs.number", "calls.tell", "a state has no such moment", "node On change"],
];

test.each(REFUSED)("%s to %s tells why, and what to do instead", (from, to, why, instead) => {
  const refs: [PortRef, PortRef] = [{ object: "a", type: source, port: from }, { object: "b", type: target, port: to }];
  const problem = new LinkTypes(types.isA).link("l", ...refs);
  expect(problem).not.toBeNull();
  const text = explainRefusal(...refs, problem!);
  expect(text).toContain(why);
  expect(text.slice(text.indexOf(why) + why.length)).toContain(instead);
});

test("a port has one of four kinds, unless its device is not known", () => {
  expect(portKind("outs.audio", source.outs.audio)).toBe("stream");
  expect(portKind("ins.any", target.ins.any)).toBe("state");
  expect([portKind("events.pressed", undefined), portKind("calls.move", undefined), portKind("callers.ask", undefined)]).toEqual(["event", "call", "call"]);
  expect(portKind("", undefined)).toBeUndefined();
});
