# Types and value types

A part of the [design](../DESIGN.md), which tells where each section is.

## 4. Types

### 4.1 Definition format

```ts
interface TypeDef {
  name: string;                 // "Lamp" or "acme.Lamp"
  version: number;              // whole number, raised only for breaking changes
  extends?: string | string[];  // "Switchable@1"
  description?: string;
  icon?: string;                // "timer", the name of an icon (14.2)
  tags?: string[];              // "light", "audio"

  ins?:    Record<string, Port>;      // others may set or feed these
  outs?:   Record<string, Port>;      // the object provides these
  events?: Record<string, EventPort>; // something that happens, with no current value
  calls?:  Record<string, CallPort>;  // call inputs: request and reply
  callers?: Record<string, CallerPort>; // call outputs: calls that the object makes through a link
}
```

Example:

```json
{
  "name": "Lamp",
  "version": 1,
  "extends": "Switchable@1",
  "description": "A light with adjustable brightness",
  "tags": ["light"],
  "ins":    { "brightness": { "type": "number", "min": 0, "max": 100, "unit": "%", "default": 100 } },
  "outs":   { "brightness": { "type": "number", "min": 0, "max": 100, "unit": "%" } },
  "events": { "overheated": { "data": { "temperature": { "type": "number", "unit": "°C" } } } },
  "calls":  { "identify": { "description": "Blink so a person can find it" } }
}
```

- **The key is the port's id.** Ports may also have a `label` for display.
- **A type has a `default`, an object has a `value`.** The definition is shared by every lamp, while the value belongs to one lamp.
- **`null` means "not set".** A port without a default is `null` until it gets a value, so a sensor that has not reported yet does not look like it measured 0. Setting an input to `null` gives it its default again.
- **Short form:** `"on": "boolean"` means `"on": { "type": "boolean" }`.
- **`description`** tells what a type or a port is for. Each argument and result of a call and each value of an event can have one too, since they are written as value types. People read the descriptions in the flow editor and the Explorer, and an AI model uses them to choose the right port. A type from others may lack descriptions, but `scripts/descriptions.test.ts` fails if a type of MiXion's own does.
- **Names:** an input and a call may not share a name, and neither may an output, an event and a call output. This lets a flow refer to a port simply as `lamp.on`.
- **`setting: true`** marks an input that is usually only typed in, such as the time of a Delay. An editor shows it as a setting, and as an input only when somebody chooses that. On a node for an object that exists it is an input, unless it needs `edit` (12.3).
- **`control: true`** marks an input, an output or a call that a node in a flow has a control for (11.7).
- **`seconds`** of a call is how long the call may take, from 1 to 3600. Without it, the limit is 30 seconds. The type of the callee defines the limit, since only the callee knows how long its work can take. The limit is therefore the same for a program, an agent, an event and a call output that makes the call. A caller can give up earlier.
- **`detail: true`** marks an output, an event, a call or a call output that few need. An editor leaves it out of the node until somebody asks for it, or links it.
- **`icon`** is what people see a type by, in lists, in flows and on dashboards. A type that extends others has the icon of the first that has one, unless it says something else. Only names are possible, so no type can make a page load something from elsewhere.
- **`persist: false`** marks an input or output that is not worth saving when its object is persistent (7.3).
- **Unknown options are ignored with a warning** to the program that registers the type. A program made for a later version of MiXion can then still use an older hub, and a spelling mistake such as `maximum` for `max` is noticed. An unknown *type* is refused.

### 4.2 The five sections of ports

| Section | Set by | Use for |
|---|---|---|
| `ins`, the inputs | other clients or a link | settings, and streams to consume |
| `outs`, the outputs | the object's owner | reported state, and streams produced |
| `events` | the object's owner | occurrences: button pressed |
| `calls`, the call inputs | other clients, a linked event or a linked call output | actions that need arguments or a reply |
| `callers`, the call outputs | the object's owner | calls to another object, which a link chooses |

In a flow diagram, inputs and calls are on the left of a node, and outputs, events and call outputs are on the right.

**A call output has `args` and `result`, like a call.** They tell what the object sends, and what it needs back. The object does not know which other object it calls, since a link decides that:

```json
"callers": {
  "run": {
    "description": "Gets the answer for the agent",
    "args":   { "text": { "type": "string" } },
    "result": { "text": { "type": "string", "default": "" } }
  }
}
```

**Streams are ordinary inputs and outputs.** The type decides how the port behaves: a `number` has a current value, and `audio` is a flow of frames. A microphone has an `audio` output, and a speaker has an `audio` input. Texts for people say input and output, and the code has the shorter `ins` and `outs`.

**An input and an output may have the same name.** The input is what was *requested*, and the output is what is *actually the case*. A lamp that has lost power has `ins.on = true` and `outs.on = false`.

An input can **follow** one output, unless it is declared `"multi": true`. This suits AND, OR and mixers. The owner then receives each value or frame together with its source. Events are different: any number of them can be linked to the same input or call (section 9).

### 4.3 Inheritance

- `extends` takes one or more types, which must already be registered.
- A type has all the ports of its parents, and its objects are found when someone searches for a parent. A client that knows `Switchable` can therefore control lamps, sockets and types added later.
- A child may change an inherited port's `default`, `label` and `description`, and mark it with `setting`, `persist`, `control` or `detail`, but nothing else. A child may also change the `seconds` of a call.
- If two parents define the same port differently, the type is rejected. Inheriting the same port twice from one shared ancestor is fine.
- A type also has the tags of its parents, so a search for `light` finds `acme.Lamp` if it extends `Lamp`.
- A `Switchable` has the call `toggle`. The SDK handles it by setting `ins.on`, unless the program does something else.
- Prefer small parents that describe one ability (`Switchable`, `AudioSource`) over large ones.

### 4.4 Versions

The version changes only when existing clients would break.

| Change | Version |
|---|---|
| Add an input or output **with a default**, or a stream | same |
| Add an event, a call or a call output | same |
| Add an argument with a default to a call or a call output | same |
| Add a value with a default to the result of a call or a call output | same |
| Change the `seconds` of a call | same |
| Change a description, label, icon or tag | same |
| Add an input or output without a default, or a required call argument | new |
| Rename or remove a port, or change its type, range, default or direction | new |
| Change the data of an event, or change the result of a call in another way than above | new |
| Change `extends` | new |

**A caller gets the default of a value that the result lacks.** An older program does not return a value that was added to the result later, and the hub then fills in the default.

An object can offer `Lamp@1` and `Lamp@2` together while clients move over.

**One exception was made on 2026-12-22,** when many ports of the standard types were renamed, such as `state` to `status`, and their types stayed at version 1. All stored data is converted at once (13.7), and no plugins from others existed that would break.

### 4.5 Publishing types at run time

Any approved client can register a type. Sharing *objects* of that type is what needs approval (section 12). The hub compares the definition with what it already has:

| The definition is | Result |
|---|---|
| new | stored |
| identical to the stored one, or lacks only ports that could be added without a new version | accepted, nothing changes |
| the stored one plus compatible additions | merged, and clients using the type are told |
| incompatible | rejected with `type_conflict` and a list of the differences |

- **Old and new clients can run together.** If a lamp was built before `identify` existed, the hub lists that port as `missing` in the lamp's descriptor. Clients can check `lamp.has("calls.identify")`.
- **Leaving out a port does not remove it.** The hub cannot tell a removal from an older client, so a removal needs a new version.
- **The order does not matter.** If the new `acme.Plug@1` has an output without a default that the old one lacks, the second to register is refused, whichever it is. Otherwise the same two clients would work or fail depending on which connected first.
- **If descriptions, labels or icons differ, the hub keeps those that it has,** for as long as a client that has registered the type, and may `share` it, is connected. The client that registers the type with other texts gets a warning. After that, the texts from the next such client are used.
  - A corrected description therefore needs no new version. It is used when the client connects again, such as after its plugin has been updated.
  - Texts from a client that may not share the type are only used until one that may has registered it. The same is true for the texts of saved objects' types, which the hub has when it starts. A client can thus not change what people and models read about the types of others.
  - A text that only one of the definitions has is used. Tags are combined.
  - The texts of the standard types are always those of the hub, and nobody is warned about others.
- **If the `seconds` of a call differ, the longest time is used,** whichever client registered the type first.
- **Additions to a parent are checked against its children.** They are rejected if a child already uses the name.
- **Name clashes:** standard type names are reserved. Others should use a prefix, such as `acme.Lamp`.
- **Clients cannot add to standard types.** A client can register one as it is, or an older version of it. Additions come with a new version of the hub.
- **The standard types so far** are `Switchable`, `Lamp`, `TemperatureSensor`, `AudioSource`, `VideoSource`, `Collection`, `Hub`, `Clients`, `Plugins`, `Network`, `Flow`, `Flows`, `Functions`, `SharedValues`, `Recorder`, `ModelProvider`, `Harness`, `Agent`, `Session`, `AskAgent`, `Tool`, `SessionManager`, `Instructions`, `Skill`, `AgentFiles`, `McpClient`, `AudioSink`, `AudioStation`, `AudioModel`, `SpeechToTextModel`, `TextToSpeechModel`, `NoiseSuppressionModel`, `Voice`, `Voices`, `SpeechToText`, `TextToSpeech`, `Dashboard`, `Dashboards`, `Scenes` and `ScenesMaker`.
- **During development,** `hub --dev` allows an incompatible replacement if no other client is sharing objects of that type.

Types other than the standard ones normally live in the hub's memory only. Clients register them again when they reconnect.

### 4.6 Tags

A tag is a word that belongs to a type. A type has the tags in its definition and those of all its parents, and an object cannot have tags of its own. For something that is only true for one object, such as its room, use a label (7.1).

**Tags are for searching.** Any plugin can use any word:

- `hub.discover("*", { tags: ["light"] })` finds all objects whose type has the tag. With several tags, the type must have all of them.
- The Explorer shows the tags of a type, and its search and Ctrl+K find types by them.
- Use a parent type, and not a tag, for something that has ports. `Lamp@1` promises that there is an input `on`, and `light` promises nothing.
- Use words in English and in lower case, and one that is used already if it fits: `light`, `sensor`, `button`, `camera`, `audio` and `video`.

**These tags are reserved, since MiXion acts on them:**

| Tag | What it does |
|---|---|
| `ai` | Agents and MCP clients can never use the objects, and an agent cannot place the type in a flow, unless the type also has the tag `audio`. |
| `system` | As `ai`, also if the type has the tag `audio`. Dashboards do not offer the objects as tiles. |
| `audio` | An agent can place a type with the tag `ai` in a flow if it has this tag too, such as Speech to text. |
| `delay` | A loop in a flow is allowed if it passes through a node of the type (11.4). |
| `start` | The flow server tells the node when its flow has started. |
| `shared` | The type is that of a shared value (11.9), which counts as a part of a loop. The flow server makes these types. |
| `tools` | A harness type can use tools (14.7). |

A plugin can use the reserved tags for its own types, and should give `system` to a type whose objects could give an agent more access than its access rules do. A tag never gives a permission. Changing the tags does not need a new version (4.4).

## 5. Value types

### 5.1 Standard types

**Values**

| Type | Options |
|---|---|
| `boolean` | |
| `integer`, `number` | `min`, `max`, `step`, `unit` |
| `string` | `maxLength` |
| `enum` | `options` |
| `time` | milliseconds since 1970 |
| `color` | `#rrggbb` |
| `ref` | `of`: the type of object it refers to |
| `struct` | `fields`: a fixed set of named value types |
| `list` | `items`: a value type. Ordered, always sent whole |
| `map` | `items`: a value type. Entries have a key and are updated one by one |
| `any` | any of the above |

**Streams**

| Type | Options | Default delivery |
|---|---|---|
| `audio` | `formats`, sample rate, channels | realtime |
| `video` | `formats`, maximum size and frame rate | realtime |
| `text` | | reliable |
| `records` | `items`: a value type | reliable |
| `bytes` | `mime` | reliable |

**Realtime** drops old frames when a client is slow. **Reliable** drops nothing, but ends the stream of a client that falls too far behind, with `too_slow`. The client stays connected, and can open it again.

This small set is used instead of full JSON Schema because an ESP32 can check it, and a generic UI can choose a control from it: a slider for a `number` with a range, a switch for a `boolean`. It can be exported to JSON Schema, for example to offer calls as tools to an AI model.

- `step` is a hint for controls and is not checked, since decimal numbers are rarely exact.
- `maxLength` counts Unicode characters, not bytes, so every language gets the same answer.
- `null` is refused inside a value, also in `any`, because it means "delete" in a change (6.1). What is not set is left out.

### 5.2 Matching: what may be linked to what

The question is always: *can every value from this output be used by that input?* It works like assignment in TypeScript and compares structure, not names.

| From | To | Allowed |
|---|---|---|
| a type | the same type | yes |
| any value type | `any` | yes |
| `any` | a specific type | no, use a Convert |
| `integer` | `number` | yes |
| `enum` | `string` | yes |
| `enum` | `enum` | if the target has all the options |
| `struct` | `struct` | if all required target fields are present and match; extra fields are ignored. A field with a default is not required, but if the source may leave it out, it does not satisfy a required one |
| `list`, `map` | same kind | if the items match |
| `ref` of `Lamp@1` | `ref` of `Switchable@1` | yes, when the first extends the second |
| `audio`, `video` | same type | yes; formats are agreed when the stream opens |
| `bytes` | `bytes` | unless both have a `mime` and they differ |

- **Units** must be equal if both ports have one. Nothing is converted silently.
- **Ranges** do not prevent a link. A value outside the target's range is refused, the input keeps its previous value, and the link shows the problem. An editor should warn when the ranges differ.

### 5.3 Generic ports

`any` is not enough for a node type such as Fallback. If its inputs and output were all `any`, the output could not be linked to a lamp, because the type would be lost.

Such node types use a **type variable**, written with `$`:

```json
{
  "name": "logic.Fallback",
  "version": 1,
  "ins": {
    "value":    { "type": "$T" },
    "fallback": { "type": "$T" },
    "after":    { "type": "number", "unit": "s", "default": 30 }
  },
  "outs": { "value": { "type": "$T" } }
}
```

- All ports marked `$T` on one object have the same type. This is the same idea as `<T>` in TypeScript.
- The first link decides what `T` is. If a `boolean` is linked to `value`, the other two become `boolean` as well.
- A later link may widen `T` from `integer` to `number`, or from `enum` to `string`, if all existing links still fit. Two enums with different options give `string`.
- `T` becomes free again when the last link is removed.
- `T` takes the unit of the linked port, but not its range. Otherwise a node linked to a sensor with the range 0–100 would refuse values from a second source that goes to 120.
- Linking an output to an input of type `any` does not decide `T`, since `any` accepts everything. A Fallback linked to a Log can therefore still be linked to a lamp.
- A `$T` port cannot have a default in the type, because the type of the default would be unknown. Each object can still be given a value.
- In version 1, a type variable can represent a value type but not a stream type.

So use **`any`** when the type does not matter (Log, Display), and **`$T`** when it must be the same in several places (Fallback, Select, Equals).

**Left out of version 1:** unions such as "number or string", conditions on `$T`, and any kind of computed type. These make matching hard to explain in an editor.
