# Flows

A part of the [design](../DESIGN.md), which tells where each section is.

## 11. Flows

Flows belong to the flow server, not to the hub. `Flow@1` is a standard type, so any editor can show and change any flow.

### 11.1 Flow server

The flow app is a plugin (section 14) with two parts:

- **The editor** is a web app for the palette, drawing and monitoring.
- **The flow server** is a background program that runs the flows and their nodes, so they continue when the editor is closed.

Each flow is a persistent object (7.3), so the hub saves it. If the flow server is down, direct links between devices still work because they live in the hub, but the nodes that flows have created stop.

There is one flow server. Since `Flow@1` is a standard type, there can be others later, for example on another machine, and whoever makes a flow chooses where it runs. Flows never move by themselves.

### 11.2 The Flow type

```json
{
  "name": "Flow",
  "version": 1,
  "ins": {
    "draft":     { "type": "struct", "fields": { "nodes": "any", "links": "any", "layout": "any" } },
    "autostart": { "type": "boolean", "default": true },
    "folder":    { "type": "string", "default": "" }
  },
  "outs": {
    "active":   { "type": "struct", "fields": { "nodes": "any", "links": "any", "layout": "any" } },
    "deployedBy": { "type": "struct", "fields": { "client": "string", "user": { "type": "string", "default": "" }, "agent": { "type": "string", "default": "" } } },
    "hasMandate": { "type": "boolean", "default": false },
    "status":   { "type": "enum", "options": ["stopped", "starting", "running", "error"], "persist": false },
    "errors":   { "type": "map", "items": "string", "persist": false }
  },
  "calls": { "deploy": {}, "start": {}, "stop": {}, "rename": { "args": { "name": "string" } } }
}
```

**Flows are in folders,** which people see as a tree. A flow has the name of its folder in `folder`, such as `Light/Hall`, where `Hall` is inside `Light`. A folder is there for as long as a flow is in it. It makes no difference to what a flow does, so it is changed at once, without a deploy.

The fields of `nodes` and `links` are simplified to `any` here. The final definition will describe them fully.

An example of the content of `draft`:

```json
{
  "nodes": {
    "motion": { "object": "esp32-a1b2c3/motion" },
    "delay":  { "create": "time.OffDelay@1", "ins": { "seconds": 120 } },
    "lamp":   { "object": "esp32-a1b2c3/lamp" }
  },
  "links": {
    "l1": { "from": "motion.active", "to": "delay.input" },
    "l2": { "from": "delay.output", "to": "lamp.on" }
  },
  "layout": { "motion": [40, 80], "delay": [240, 80], "lamp": [440, 80] }
}
```

A node is either an existing object (`object`) or created for this flow (`create`). Nodes and links are maps, so moving or adding one sends only that change.

A node can also have `shown`, a list of what the editor shows on it besides the usual ports: settings of a created node, such as `seconds`, and details, such as `outs.speed` (4.1). Those with a link are always shown.

`layout` has the place of each node, and after it the width and the height if somebody has chosen them by dragging its corner, such as `[240, 80, 400, 300]`. A node is never smaller than what it shows. Only one that can use more height, such as a graph or a long text, can be made higher.

### 11.3 Editing and deploying

- Editors change the **draft**. Nothing happens in the real world until someone calls **deploy**.
- Deploying first checks the whole flow. If something does not match, the active flow keeps running and the errors are listed. Deploying a stopped flow also starts it.
- **Errors are listed by place** in the output `errors`, such as `nodes.lamp` or `links.l1`. The draft is checked all the time, and its errors have `draft.` in front.
- **A call output can have one link** (9). In the editor, a new link from it replaces the one before, as a new link to an input that follows an output does.
- **A refused link tells why, and what to do instead,** such as "Put the node On change between them". The texts are in `apps/flow/shared/refusals.ts`, and both the flow server and the editor use them, so an agent gets the same answer as a person. The hub refuses the same links, but only tells what does not fit, since it knows nothing about nodes. [OVERVIEW.md](../OVERVIEW.md#links-how-one-object-affects-another) has the table.
- Only nodes that have changed are restarted. A timer in an unchanged node continues.
- A missing device does not stop a flow. The status becomes `error`, and the flow recovers when the device returns.
- The state of a node, such as a running timer, is lost if the flow server restarts. Version 1 accepts this.
- **A node that the hub saves (7.3), such as a harness, is kept** when the flow server or its plugin restarts, and when the flow is stopped. It is removed when its node is removed and the flow is deployed, or when the flow is removed. The session of a harness stays (14.7). If somebody removes the object itself, the node gets a new one.

**Moving flows.** A flow can be exported to a JSON file, and imported as a new flow on the same hub or another one. The file has a version, which is 3 since names in versions 1 and 2 have changed. `bun mixion convert <file>` gives an earlier file the new names (13.7). The file also has the draft, the names and types of the devices that it uses, which plugins it needs and, if chosen, the code of its functions and scripts.

- **Code:** exporting and importing it both need the permission `code`. Using what is on the hub already does not. The code is included unless somebody chooses not to, with a reminder to check it for passwords. It is shown before it is imported.
- **The same name:** if the hub has the same code already, it is used, also if it got another name in an earlier import. If it has other code with that name, the new one gets another name, unless somebody chooses to make it a new version.
- **Devices:** somebody else has other devices, so the import asks which of them to use instead, and lists those that fit the links. This can also be left for later.
- **What is missing** is an error in the draft, and the import tells which plugins have it.

### 11.4 Node types

A node type is an ordinary type that somebody offers, so a node of it represents an ordinary object. The flow server offers the ones that come in packages, such as logic, math, time and ai, and their types are named after the package: `time.Delay`. The built-in packages have the same format as those from plugins. The first set was: Constant, Compare, Equals, And, Or, Not, Select, Delay, OffDelay, Timer, Time of day, OnChange, Scale, Convert, Fallback, Initial, Start, Send, Text, Text box, Show, Collect and Log. `ai.Tool` came later (14.7).

**The palette shows node types in groups,** which are the categories that the types are offered with. Shared values (11.9) come first, and then the built-in groups in the order below. Other groups, such as AI and those of plugins, come after them by name. The objects that exist come last.

| Group | Node types |
|---|---|
| Logic | And, Or, Not, Equals, Compare, Select |
| Values | Constant, Initial, Fallback, Convert, Scale, Collect, Text |
| Events | Start, Send, On change |
| Time | Delay, Off delay, Timer, Time of day |
| Display | Show, Log, Text box, Graph, Video player |

**Collect** keeps the latest values in a list, for a graph or a calculation. Its output `points` has the time of each value, and `values` has the values alone. The setting `most` is how many there can be, and the oldest one goes first. A value is added each time it changes, or with `every` after a number of seconds. The list is empty after a restart. The whole list is sent each time, which suits sensors, but not many values in a second.

**Time of day** is on between two times, such as from 22:00 to 6:00, every day, on weekdays or at weekends. A night belongs to the day that it begins on. It uses the clock and time zone of the machine that the flow server runs on.

**Text** puts values into a text, such as "It is {a} degrees outside", and can send it as an event with the field `text`. That is what the call `send` of a harness takes (14.7). Its call `send` also returns the text, so that a call output can get it, such as `run` of Tool. It has room for four values, `a` to `d`, and gives nothing while one that it uses is missing.

**Values at startup.** A link does not pass on a value that has never been set, so a lamp keeps its state when a flow starts. Three node types give a value to begin with:

| Node type | What it does |
|---|---|
| Constant | always has the same value |
| Initial | has a first value until its input gets one, and follows the input after that |
| Start | sends an event when the flow starts, but not when changes are deployed to a flow that runs |

Start and Send together set an input once at startup. If the input also follows a sensor, use Initial instead, since the sensor may answer first.

**Settings** are ordinary inputs. A changed setting is used without restarting the node.

**A node type with `run` also gets the hub,** as `run(node, { hub })`, for what its own ports cannot tell, such as the history of what is linked to it. Node types are trusted with that (11.5).

**How nodes compute:**

- A node computes again when any of its inputs changes.
- If an input it needs is `null`, the output is `null`.
- A loop is refused when deploying, unless it passes through a node type with the tag `delay`, such as Delay. A link from a call output counts in the direction of the call. The result that comes back does not make a loop. Nodes that the flow has created and shared values (11.9) count as a part of a loop. A device can be linked to itself, as in a thermostat.
- Log uses `follow`, so it shows earlier entries first and then live ones.

**Functions and scripts** contain code written by the user. Their ports and their code are written in the editor, and each registers its own type, such as `function.Average` or `script.HallLight`. They are in the palette, and all flows can use them, like any other node. TypeScript comes first. Python comes later, with a runner of its own.

- Each port can say what it is for. People see it when the mouse is over the port of a node, as for all other nodes.
- A **function** computes its outputs from its inputs, like most node types.
- A **script** runs once, when the node starts, and says what the node does: it listens to inputs and calls, returns the results of calls, sets outputs, sends events, and makes calls through its call outputs. It can remember values and use timers, which end together with the node.

```ts
let timer;
ins.motion.onChange((motion) => {
  clearTimeout(timer);
  if (motion) outs.on.set(true);
  else timer = setTimeout(() => outs.on.set(false), ins.seconds.value * 1000);
});
calls.fade.handle(({ level, seconds }) => events.fading.emit({ level, seconds }));
calls.tell.handle(async ({ text }) => {
  const { text: forecast } = await callers.weather({ text });
  return { text: `${forecast} It is ${ins.temperature.value} degrees now.` };
});
```

- The code has `ins`, `outs`, `events`, `calls` and `callers`, which work as in the SDK. `setTimeout` and `setInterval` belong to the node, and `onStop` is told when it ends. After that, using a port fails, which also ends a loop that waits.
- The value of a state is read with `value`, such as `ins.power.value`. Calculating or comparing with the port itself, such as `ins.power < 5`, is an error that says so. Without the error, the comparison would always be false. `===` and `if (ins.motion)` cannot be noticed, since JavaScript does not ask the port for a value there.
- Names start with a capital letter. A function and a script cannot have the same name.
- A new one is placed in the open flow at once.
- Calls, call outputs and events can have any number of named values, and so can the results of calls and call outputs. A call of a script may take 30 seconds, or the `seconds` that are written in the editor.
- If a part of the code fails, it is an error of the node until the same part succeeds. The outputs of a function are then `null`.
- A function or script can only be removed when no flow uses it.

**Versions.** All nodes follow the same rule, whether they are built in, come from a plugin or were written in the editor: **a node keeps its version until somebody chooses another one.**

- A node shows its version, and tells if there is a newer one. It can then be updated alone, or everywhere, which means all nodes with that type in all flows.
- Saving a function or script makes a new version. If it was opened from a node, that node gets the new version, and no others.
- An update changes the draft, and is used after a deploy. Settings that the new version does not have are removed.
- Old versions that no flow has are forgotten when the flow server starts, so that undo works until then.

**Who may write code:** only identities with the permission `code` (12.3) can see, change or import the code of functions and scripts. Everybody who may edit flows can use those that are there. A flow contains only their names, and not their code, since everybody who may edit flows could otherwise run code. The flow server shares the code through an object with the standard type `Functions@1`.

### 11.5 Trusting node types

In version 1, node types, functions and scripts run inside the flow server's process. They can then do everything the flow server can, so **installing a plugin with node types or writing code means trusting it completely**. Installing needs `admin`, and writing code needs `code`. Until code runs in a process of its own, `code` gives nearly the same power as `admin`, because the code can read files and keys.

**A flow may do what the one who deployed it may do** (12.3), so that the flow of a guest cannot open a lock. Each flow has a mandate from them, and its links, its nodes and the agents in it use that.

- **It is checked when somebody deploys.** They need `read` for what the flow reads, `use` or `edit` for what it sets and calls, and `create` for its nodes. Otherwise the active flow goes on as before, and what is missing is told by place, like other errors.
- **Later, it is checked each time.** If the one who deployed the flow loses a permission, what needs it stops, and the flow shows the error. It goes on when somebody else deploys it. The same happens if their client is removed.
- **To start and stop a flow needs only `use`,** and it still has the permissions of the one who deployed it.
- **Flows from before this** have the permissions of the flow server, which are `use` and `edit` for everything, until they are deployed again. The flow editor says so.

Code in a function or a script is not limited by this, since it runs inside the flow server.

Later, each flow and each package of node types can run in a process of its own, with its own key and permissions. An endless loop then stops only one flow. Because they only use the normal MiXion API, they will not need to change.

### 11.6 Flows as nodes, later

A flow could have ports of its own and be used as a node in another flow. `Flow@1` leaves room for this: such a flow would register its own type that extends `Flow@1`, with the chosen ports added.

### 11.9 Shared values

A flow only knows its own nodes. A **shared value**, such as "Somebody is home", is how flows tell each other something. One flow works it out, and others use it. It is an object on the hub, so dashboards, agents and the Explorer use it too, and its history can be recorded.

- **It is made in the editor,** with a name and what it is: on or off, a number, a text, a choice or a colour. A number can have a unit and a range. It is then in the palette, under Shared values.
- **Each has a type of its own,** such as `shared.SomebodyIsHome@1`, with the tag `shared`. Its input and its output have the right kind, unit and choices, and links are checked as usual. What it is cannot be changed later. The name can.

| Port | What it is for |
|---|---|
| input `value` | a link from any number of flows, or a control |
| output `value` | what it is now |
| call `set` | set it once, with an event such as from Send |
| call `toggle` | only if it is on or off, such as for a button |
| call `rename`, output `saidLast` | details, which nodes leave out |

- **The latest change counts,** whichever flow, program or person makes it. An ordinary input refuses a second link, since two flows would otherwise decide over the same lamp without knowing it. The input of a shared value therefore has `multi` (9), and the flow server decides what it means.
- **Only a change counts.** After a restart, everything that is linked to it tells its value again. The flow server has saved what each of them said last, in `saidLast`, so this does not replace a newer value. A value that is missing or `stale` changes nothing.
- **It begins** as off, or as the first choice. A number, text or colour has no value until it is set.
- **It is kept** by the hub, also when nothing uses it, until somebody removes it. Flows that use it then have an error.
- **A loop through a shared value is refused** within one flow, also when the value is on the canvas twice. A loop through several flows is not found yet.

The flow server makes them, through an object with the standard type `SharedValues@1`. Its call `make` needs no permission besides the one to use that object, so an agent can be allowed to make them too.

### 11.10 Flows that an agent makes

Somebody writes "Help me make a flow that …" or "Help me make a function that …" in Chat, and an agent makes it. The input `flows` of the agent (14.7) decides what it may do:

| `flows` | Tools |
|---|---|
| `off`, which it is from the start | none |
| `read` | `flow_nodes` finds objects and node types by words, with their ports. `flow_read` lists the flows, or reads one |
| `draft` | also `flow_draft`, which makes a flow or changes the draft of one, `flow_deploy` and `flow_code` |

- **A draft does nothing.** To deploy is a tool of its own. It always asks a person, and shows which objects the flow can change, and what is new, changed and removed. Nobody can answer "always" to that.
- **What somebody said yes to is what is deployed.** The call `deployDraft` of `Flow@1` is given the draft that was shown, and refuses if somebody has changed it since.
- **People and agents change the same draft.** The call `changeDraft` is given what the agent has read, and refuses if it is not like that any more. The agent must then read it again. Moving a node does not count as a change.
- **The rules of the agent count in flows too.** They are checked by our code, for everything that it adds: it can only use objects that it may read, and only link to those that it may change. A setting that chooses an object is checked in the same way. With `ask`, the question before the deploy is enough. What people have put into the flow stays, and an agent sees that there is an object which it may not use, but not which one.
- **It cannot use nodes with the tags `ai` or `system`,** such as an agent or a flow, which could have more permissions than itself. Those that work with audio are allowed.
- **Our code places the nodes,** from left to right as the links go. Those that were there are not moved.

**From the flow editor,** "Help me change this flow" opens a new session in Chat, at `#/chat/flow/plugin-flow/hall`. The message is begun with the name and the id of the flow, and the person writes the rest. An agent that may make drafts is chosen, if there is one.

**Functions and scripts.** When no node type fits, the agent can write one. It is the person who saves it, with their own permission `code`, and not the agent. A harness does not have that permission, since code can do everything that the flow server can.

- The request has the code and the ports, and Chat shows them. "Save it" saves the function from that browser, and the answer to the agent is its type, such as `function.DewPoint@1`.
- A function can be tried first, with values that the person chooses. The call `try` of `Functions@1` runs it once, without saving it. A script cannot be tried, since it goes on for as long as its node.
- The agent gets mistakes in how the code is written at once, before anybody is asked.

**What a model is told.** The tools explain themselves, a short text tells the order to use them in, and the skill `make-a-flow` has complete examples. It comes with `packages/agent`, and agents with `draft` always have it. The tests make the flows in the examples, so they always work.

**The object `Flows@1`** of the flow server has the output `nodeTypes`, which are the types that nodes can have, and the call `make` for a new flow. The hub only shows offers to those who may create objects, and a harness may not. It has the tag `system`, so agents cannot use it without the tools.

MCP clients (14.10) do not have these tools yet.

### 11.11 How ports and links look

[OVERVIEW.md](../OVERVIEW.md#port-symbols-in-the-flow-editor) has the symbols and their rules. The shape and the colour of a symbol tell the kind of the port, and a tip on an input tells that it accepts events. This section has what the drawings do not tell.

| Kind | Symbol | Link that begins there |
|---|---|---|
| State | circle | a thin line |
| Stream | upright bar | a thick line |
| Event | diamond | a dashed line |
| Call | square, with a tip on a call input | a double line |

- **A link has the colour of the output that it begins at.** A link looks the same whatever value it carries. A boolean is only one special case of a value, so a look for `true` could not become a general rule.
- **A link that is overridden** (9) is dotted. A link with an error is red, and a selected link has a wide edge.
- **A linked output is filled,** and keeps the colour of its own kind.
- **While a link is drawn from an input,** the outputs that fit are filled with their own colours, and the others fade.
- **The popup of a call input and of a call output** has the arguments and the result.
- **A port of a device that is not known** is a grey circle, since its kind is not known either.
- **A node shows the values of its state ports.** Streams, events and calls show no value.
- **The popup of a port,** which is shown when the mouse is over the port, has the description, the kind and direction such as "state input", and the whole type with its range and unit. For a state whose value is received, the popup also has the value. The node itself does not show types.
- **A type that links decide** is `$T` in the popup until a link has decided it, and is then the type itself (5.3).

**The editor limits which values it receives,** since a flow can have many ports, and some of them change all the time:

- **A port receives values only while they can be read:** its node is in view, the page is visible, and the zoom is at least 50 %.
- **A port receives at most 2 values each second,** and at most 10 while the mouse is over it. The hub leaves out the values between, and the latest one always comes.
- **A large value is only received while the mouse is over its port,** and the node shows "…" the rest of the time. A list, a map, and any value of more than 1000 characters are large.
- **A node that displays a value, such as Show,** receives it while the node is in view, also a large one, with the same limits for each second.
- **The node Log receives its entries only while it is in view** and the zoom is at least 50 %. It then receives every value, without the limit for each second, since a log should not leave any out. When it can be read again, it gets the earlier entries from the history of its input, which has the latest 1000.
- **The Inspector shows all values of the node that is selected,** also the large ones, and each at most 10 times a second. The log of a selected node Log has every value there too.

The colours are `--port-state`, `--port-stream`, `--port-event` and `--port-call` in [look.md](look.md).
