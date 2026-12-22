import { expect, test } from "bun:test";
import { TypeRegistry } from "@mixion/core";
import ai from "@mixion/node-types-ai";
import logic from "@mixion/node-types-logic";
import math from "@mixion/node-types-math";
import time from "@mixion/node-types-time";
import { CALLS_ALREADY, FOLLOWS_ALREADY } from "../shared/refusals";
import { checkFlow, type FlowContent, type Surroundings } from "../shared/flow";

const types = new TypeRegistry();
for (const { type } of [...ai, ...logic, ...math, ...time]) types.define(type);
types.define({ name: "acme.Heater", version: 1, ins: { on: "boolean" }, outs: { temperature: "number" } });
types.define({ name: "acme.Camera", version: 1, outs: { picture: "video" } });
types.define({ name: "acme.Bell", version: 1, callers: { ask: { result: { text: "string" } } }, calls: { ring: {} } });
types.define({ name: "acme.Screen", version: 1, ins: { picture: "video" } });
const OBJECTS: Record<string, string> = {
  lamp: "Lamp@1",
  heater: "acme.Heater@1",
  camera: "acme.Camera@1",
  screen: "acme.Screen@1",
  bell: "acme.Bell@1",
};
const around: Surroundings = {
  type: (id) => types.get(id),
  typeOfObject: (id) => OBJECTS[id],
  isOffered: (type) => !type.startsWith("acme."),
  isA: types.isA,
};

/** Nodes as "lamp" (an object) or "logic.And" (to create), and links as "a.output > b.input". */
function flow(nodes: Record<string, string | [string, object]>, ...links: string[]): FlowContent {
  return {
    nodes: Object.fromEntries(
      Object.entries(nodes).map(([id, node]) => {
        const [type, ins] = [node].flat() as [string, Record<string, unknown>?];
        return [id, type.includes(".") ? { create: type.includes("@") ? type : `${type}@1`, ...(ins && { ins }) } : { object: type }];
      }),
    ),
    links: Object.fromEntries(
      links.map((link, index) => {
        const [from = "", to = ""] = link.split(" > ");
        return [`l${index + 1}`, { from, to }];
      }),
    ),
  };
}

const CASES: [string, FlowContent, Record<string, string>][] = [
  [
    "a value and several events for one input",
    flow(
      { a: "lamp", s: "logic.Send", t: ["logic.Send", { value: 20 }], c: "logic.OnChange", st: "logic.Start" },
      ...["a.brightness > c.input", "c.changed > a.brightness", "s.sent > a.brightness", "st.started > s.send"],
      ...["t.sent > a.brightness", "st.started > a.toggle", "c.turnedOn > a.toggle"],
    ),
    {},
  ],
  [
    "an event that cannot set an input",
    flow({ a: "lamp", s: "logic.Start", t: "logic.Send", and: "logic.And" }, "s.started > a.on", "t.sent > and.input"),
    {
      "links.l1":
        "s.started cannot be linked to a.on. The input needs exactly one value to hold, and the event has none. Put the node Send between them, which holds the value that the input should get",
      "links.l2":
        "t.sent cannot be linked to and.input. The input combines states that all hold at the same time, and an event is already over. Use an output that holds the state, such as the output of Timer, or a call, if there is one",
    },
  ],
  [
    "an exclusive link next to another one",
    {
      nodes: flow({ a: "lamp", s: "logic.Send", n: "logic.Not" }).nodes,
      links: { l1: { from: "s.sent", to: "a.on" }, l2: { from: "n.output", to: "a.on", exclusive: true } },
    },
    { "links.l2": "a.on has an exclusive link, which must be the only one" },
  ],
  ["an empty flow is fine", {}, {}],
  [
    "a normal flow is fine",
    flow({ a: "lamp", d: "time.OffDelay", not: "logic.Not" }, "a.on > d.input", "d.output > not.input"),
    {},
  ],
  ["a device that nobody knows can come later", flow({ a: "ghost", b: "logic.Not" }, "a.what > b.input"), {}],
  [
    "types that differ",
    flow({ a: "lamp", b: "logic.Not" }, "a.brightness > b.input"),
    { "links.l1": 
        "a.brightness cannot be linked to b.input. The types do not fit: number cannot be used as boolean. Put the node Compare or Convert between them",
    },
  ],
  [
    "a port that does not exist",
    flow({ a: "lamp", b: "logic.Not" }, "a.colour > b.input"),
    { "links.l1": 'Lamp@1 has no output, event or call output "colour"' },
  ],
  ["a node that does not exist", flow({ a: "lamp" }, "a.on > b.input"), { "links.l1": 'There is no node "b"' }],
  [
    "two links to one input",
    flow({ a: "lamp", b: "logic.Not" }, "a.on > b.input", "b.output > b.input"),
    {
      "links.l2": `b.output cannot be linked to b.input. ${FOLLOWS_ALREADY}`,
      "nodes.b": "It is part of a loop. Put a Delay in the loop",
    },
  ],
  [
    "two links to one device, through two nodes",
    flow({ a: "lamp", b: "lamp", not: "logic.Not" }, "a.on > not.input", "not.output > a.on", "not.output > b.on"),
    { "links.l3": "not.output is linked to b.on already" },
  ],
  ["many links to And", flow({ a: "lamp", h: "logic.Not", b: "logic.And" }, "a.on > b.input", "h.output > b.input"), {}],
  ["an event linked to a call", flow({ t: "time.Timer", a: "lamp" }, "t.finished > a.identify"), {}],
  ["a type that nobody offers", flow({ a: "acme.Heater" }), { "nodes.a": "Nobody offers to create acme.Heater@1" }],
  ["a type that is not known", flow({ a: "acme.Ghost" }), { "nodes.a": "The type acme.Ghost@1 is not known" }],
  ["a node that is nothing", { nodes: { a: {} } }, { "nodes.a": 'It needs either "object" or "create"' }],
  ["a node with a bad id", { nodes: { "a.b": { object: "lamp" } } }, { "nodes.a.b": "Its id must be letters, digits, _ and -" }],
  [
    "a setting with a bad value",
    flow({ a: ["time.OffDelay", { seconds: "many" }] }),
    { "nodes.a": "seconds must be a number" },
  ],
  ["a setting that does not exist", flow({ a: ["logic.Not", { x: 1 }] }), { "nodes.a": "x is not an input of logic.Not@1" }],
  [
    "a setting of a type that a link decides",
    flow({ a: ["logic.Constant", { value: "warm" }], b: "lamp" }, "a.value > b.brightness"),
    { "nodes.a": "value must be a number" },
  ],
  [
    "the setting of an input with a link is not used",
    flow({ a: "lamp", b: ["logic.Not", { input: 7 }] }, "a.on > b.input"),
    {},
  ],
  [
    "a setting for a device",
    { nodes: { a: { object: "lamp", ins: { on: true } } } },
    { "nodes.a": "Only created nodes have settings. Use a Constant to set a value" },
  ],
  [
    "a loop",
    flow({ a: "logic.Not", b: "logic.Not", c: "logic.Not" }, "a.output > b.input", "b.output > a.input", "b.output > c.input"),
    {
      "nodes.a": "It is part of a loop. Put a Delay in the loop",
      "nodes.b": "It is part of a loop. Put a Delay in the loop",
    },
  ],
  ["a loop through a Delay", flow({ a: "logic.Not", b: "time.Delay" }, "a.output > b.input", "b.output > a.input"), {}],
  [
    "a thermostat",
    flow({ h: "heater", c: "math.Compare" }, "h.temperature > c.value", "c.output > h.on"),
    {},
  ],
  ["a tool whose answer is a text", flow({ t: "ai.Tool@2", a: "logic.Text" }, "t.run > a.send", "t.used > a.send"), {}],
  [
    "two links from one call output, through two nodes",
    flow({ a: "bell", b: "bell", x: "logic.Text", y: "logic.Text" }, "a.ask > x.send", "b.ask > y.send"),
    { "links.l2": `b.ask cannot be linked to y.send. ${CALLS_ALREADY}` },
  ],
  [
    "a call output whose result is not what the call returns",
    flow({ a: "bell", s: "logic.Send" }, "a.ask > s.send"),
    {
      "links.l1":
        "a.ask cannot be linked to s.send. The types do not fit: result.text is required, but the source lacks it. Put a script between them, which returns the values that the call output needs",
    },
  ],
  [
    "a loop with a call",
    flow({ t: "ai.Tool@2", s: "logic.Text" }, "t.run > s.send", "s.sent > t.use"),
    {
      "nodes.t": "It is part of a loop. Put a Delay in the loop",
      "nodes.s": "It is part of a loop. Put a Delay in the loop",
    },
  ],
  ["streams", flow({ a: "camera", b: "screen" }, "a.picture > b.picture"), {}],
];

for (const [name, content, problems] of CASES) {
  test(name, () => expect(checkFlow(content, around)).toEqual(problems));
}
