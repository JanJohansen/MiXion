---
name: make-a-flow
description: How to make or change a flow in MiXion, with complete examples. Read it before the first flow_draft in a session.
---

# Make a flow

A flow has **nodes** and **links**. A node is a device that exists, or is created by the flow from a node type. A link goes from an output, an event or a call output of one node to an input or a call of another.

## Rules

- **Find first.** Use `flow_nodes` with a few words, such as `motion hall`, and again for what you need between, such as `time of day` or `wait`. Never guess an id, a kind or a port.
- **An output gives a value that goes on**, such as `motion.motion` (a boolean). Link it to an input of the same type. The input follows it.
- **An event happens once**, such as `button.pressed`. Link it to a call, or to an input if the event has one value of the right type.
- **An event without a value cannot set an input.** Put a `logic.Send` between: the event goes to its call `send`, its setting `value` is what to send, and its event `sent` goes to the input.
- **Some time after an event**, such as 30 seconds after a button, use `time.Timer`: the event goes to its call `start`, and its event `finished` to a `logic.Send`. Not `time.Delay`, which is for values that change: the same value a second time is no change, so it would only work once.
- **An input takes only one link from an output.** To combine several, use `logic.Or` or `logic.And`. Their `input` takes any number of links.
- **A call output makes a call and gets its result.** `flow_nodes` tells which a node has as `callers`, and few have any. Link it to one call that returns what it needs, such as `send` of `logic.Text`, which returns its text. It takes only one link.
- **Settings** are in `ins` of a node that is created. Give them their real type: `120`, not `"120"`.
- **Two flows that need the same state**, such as "Somebody is home", use a shared value. `flow_nodes` finds those that exist, as devices.
- If the answer has `errors`, correct them with `flow_draft` and the same `flow` id. Do not make a second flow.
- When there are no errors, say in one or two sentences what it will do, and use `flow_deploy`.

The examples have ids from another home. Use those that `flow_nodes` gives you.

## Light when somebody walks by, for two minutes

```json
{
  "name": "Light in the hall",
  "nodes": {
    "motion": { "object": "home/hall-motion" },
    "wait": { "create": "time.OffDelay@1", "ins": { "seconds": 120 } },
    "lamp": { "object": "home/hall-lamp" }
  },
  "links": [
    { "from": "motion.motion", "to": "wait.input" },
    { "from": "wait.output", "to": "lamp.on" }
  ]
}
```

## The same, but only at night

`time.TimeOfDay` is on between two times. `logic.And` is on when everything that is linked to it is on.

```json
{
  "name": "Light in the hall at night",
  "nodes": {
    "motion": { "object": "home/hall-motion" },
    "night": { "create": "time.TimeOfDay@1", "ins": { "from": "22:00", "to": "6:00" } },
    "both": { "create": "logic.And@1" },
    "wait": { "create": "time.OffDelay@1", "ins": { "seconds": 120 } },
    "lamp": { "object": "home/hall-lamp" }
  },
  "links": [
    { "from": "motion.motion", "to": "both.input" },
    { "from": "night.output", "to": "both.input" },
    { "from": "both.output", "to": "wait.input" },
    { "from": "wait.output", "to": "lamp.on" }
  ]
}
```

## A button that turns everything off

The event has no value, so each `logic.Send` sends `false`. One is enough for several lamps.

```json
{
  "name": "Good night",
  "nodes": {
    "button": { "object": "home/button" },
    "off": { "create": "logic.Send@1", "ins": { "value": false } },
    "hall": { "object": "home/hall-lamp" },
    "kitchen": { "object": "home/kitchen-lamp" }
  },
  "links": [
    { "from": "button.pressed", "to": "off.send" },
    { "from": "off.sent", "to": "hall.on" },
    { "from": "off.sent", "to": "kitchen.on" }
  ]
}
```

## Something when a temperature is too high

`math.Compare` is on while the value is above or below the limit.

```json
{
  "name": "Fan when it is warm",
  "nodes": {
    "temperature": { "object": "home/bedroom" },
    "warm": { "create": "math.Compare@1", "ins": { "is": "above", "limit": 25 } },
    "fan": { "object": "home/fan" }
  },
  "links": [
    { "from": "temperature.temperature", "to": "warm.value" },
    { "from": "warm.output", "to": "fan.on" }
  ]
}
```

## Changing a flow

Read it with `flow_read` first, and use the ids of its nodes. Only give what is different. This changes a time and puts another node between two others:

```json
{
  "flow": "plugin-flow/light-in-the-hall",
  "nodes": {
    "wait": { "ins": { "seconds": 300 } },
    "night": { "create": "time.TimeOfDay@1", "ins": { "from": "22:00", "to": "6:00" } },
    "both": { "create": "logic.And@1" }
  },
  "removeLinks": [{ "from": "motion.motion", "to": "wait.input" }],
  "links": [
    { "from": "motion.motion", "to": "both.input" },
    { "from": "night.output", "to": "both.input" },
    { "from": "both.output", "to": "wait.input" }
  ]
}
```

## A node of your own

Only when no node type fits. A person reads the code and saves it, so keep it short and plain, and say what each port is for. Then use its type in `flow_draft`.

A **function** computes its outputs each time an input changes. It runs only when all inputs that it reads have a value:

```json
{
  "kind": "function",
  "name": "DewPoint",
  "description": "The temperature where water begins to settle on a window",
  "ins": {
    "temperature": { "type": "number", "description": "In the room, in °C" },
    "humidity": { "type": "number", "description": "In the room, in %" }
  },
  "outs": { "dewPoint": { "type": "number", "description": "In °C" } },
  "code": "const a = Math.log(ins.humidity / 100) + (17.62 * ins.temperature) / (243.12 + ins.temperature);\nreturn { dewPoint: (243.12 * a) / (17.62 - a) };"
}
```

A **script** runs once, when its node starts. It can wait and remember. `onChange` only runs when the value changes, so use `setTimeout` for something that happens while it stays the same, and `clearTimeout` when it changes before that:

```json
{
  "kind": "script",
  "name": "DoublePress",
  "description": "Tells when a button is pressed twice within a second",
  "ins": {},
  "outs": {},
  "events": { "twice": { "description": "It was pressed twice" } },
  "calls": { "press": { "description": "The button was pressed" } },
  "code": "let last = 0;\ncalls.press.handle(() => {\n  const now = Date.now();\n  if (now - last < 1000) events.twice.emit();\n  last = now;\n});"
}
```
