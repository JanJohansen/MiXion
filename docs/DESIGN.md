# MiXion design

Status: draft 6, 2026-12-13. The type system (sections 4 and 5) is implemented. The build order is in [PLAN.md](PLAN.md).

## 1. Purpose

The name is said "MiX-ION": MiX, I/O and Nodes.

MiXion lets programs and devices share live objects, such as a lamp, a microphone or an AI chat session. Other clients find those objects at run time by type, then read, control and connect them. Data is sent only when somebody has asked for it.

Typical systems built on it are home automation and AI agents with voice and images.

**Requirements**

- Clients are a mix of browser pages, Bun/Node programs, native apps and ESP32 devices.
- Components inside one browser page use the same API, without a network.
- Clients need no advance knowledge of object names, and can handle types they have never seen.
- Clients can publish new types at run time.
- Mainly LAN. Selected objects can be made available on the internet.
- Hundreds of clients and tens of simultaneous streams.

**Not in version 1:** clustered hubs, recording of audio and video, flows inside flows, and several users. The design is prepared for several users from the start (12.4).

## 2. Parts of the system

| Part | Contains |
|---|---|
| **MiXion** | Hub, protocol, SDK, standard types, links, permissions |
| **Connectors** | Bridges to other systems: Home Assistant, Energinet, Plex, a video library, AI models |
| **Apps** | Explorer, flow server with editor, Recorder, dashboards |
| **Host** | Installs and starts connectors and apps, and serves their web pages (section 14) |

**To the hub, connectors and apps are ordinary clients.** They use the same protocol and the same permissions as any device. They can be written in any language, run on any machine, and fail without taking the hub down. The hub knows nothing about flows, lamps or Plex.

```
 Explorer    Flow editor (browser)     Dashboards      Recorder
     │              │                      │         (stores history)
     │        Flow server                  │              │
     │        (runs operators)             │              │
     └──────────────┼──────────────────────┴──────────────┘
                 ┌──┴──┐
                 │ Hub │
                 └──┬──┘
     ┌──────────────┼───────────────┬──────────────┐
   ESP32     Home Assistant      AI models       Plex
             connector           connector       connector
```

## 3. Vocabulary

| Term | Meaning |
|---|---|
| **Type** | A named, versioned definition, such as `Lamp@1` |
| **Object** | A live instance of a type, belonging to one client. Shown as a node in a flow |
| **Port** | A named connection point on an object: an in, out, event or call |
| **Value type** | What a port carries: `number`, `boolean`, `audio` and so on |
| **Link** | A lasting connection from one object's port to another's |
| **Offer** | A client's promise that it can create new objects of a type on request |
| **Flow** | A saved set of nodes and links that together do a job |
| **Operator** | A node that computes something, such as AND, Compare or Delay |
| **Plugin** | An installable package with a background program, a web app, operators, or any mix of them |
| **Host** | The program that installs and runs plugins |
| **History** | Earlier values or events from a port |
| **Recorder** | The app that stores history for selected ports |
| **Device** | An identity known to the hub: an ESP32, a browser or a program |
| **User** | A person with their own permissions; comes after version 1 |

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
  events?: Record<string, EventPort>; // things that happen, with no current value
  calls?:  Record<string, CallPort>;  // request and reply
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
- **`null` means "not set".** A port without a default is `null` until it gets a value, so a sensor that has not reported yet does not look like it measured 0. Setting an in to `null` gives it its default again.
- **Short form:** `"on": "boolean"` means `"on": { "type": "boolean" }`.
- **Names:** an in and a call may not share a name, and neither may an out and an event. This lets a flow refer to a port simply as `lamp.on`.
- **`setting: true`** marks an in that is usually only typed in, such as the time of a Delay. An editor shows it as a setting, and as an input only when somebody chooses that. On a node for an object that exists it is an input, unless it needs `edit` (12.3).
- **`control: true`** marks an in, an out or a call that a node in a flow has a control for (11.7).
- **`detail: true`** marks an out, an event or a call that few need. An editor leaves it out of the node until somebody asks for it, or links it.
- **`icon`** is what people see a type by, in lists, in flows and on dashboards. A type that extends others has the icon of the first that has one, unless it says something else. Only names are possible, so no type can make a page load something from elsewhere.
- **`persist: false`** marks an in or out that is not worth saving when its object is persistent (7.3).
- **Unknown options are ignored with a warning** to the program that registers the type. A program made for a later version of MiXion can then still use an older hub, and a spelling mistake such as `maximum` for `max` is noticed. An unknown *type* is refused.

### 4.2 The four kinds of port

| Kind | Set by | Use for |
|---|---|---|
| `ins` | other clients or a link | settings, and streams to consume |
| `outs` | the object's owner | reported state, and streams produced |
| `events` | the object's owner | occurrences: button pressed |
| `calls` | other clients or a linked event | actions that need arguments or a reply |

In a flow diagram, ins and calls are on the left of a node, and outs and events are on the right.

**Streams are ordinary ins and outs.** The type decides how the port behaves: a `number` has a current value, and `audio` is a flow of frames. A microphone has an `audio` out, and a speaker has an `audio` in.

**An in and an out may have the same name.** The in is what was *requested*, and the out is what is *actually the case*. A lamp that has lost power has `ins.on = true` and `outs.on = false`.

An in can **follow** one out, unless it is declared `"multi": true`. This suits AND, OR and mixers. The owner then receives each value or frame together with its source. Events are different: any number of them can be linked to the same in or call (section 9).

### 4.3 Inheritance

- `extends` takes one or more types, which must already be registered.
- A type has all the ports of its parents, and its objects are found when someone searches for a parent. A client that knows `Switchable` can therefore control lamps, sockets and types added later.
- A child may change an inherited port's `default`, `label` and `description`, and mark it with `setting`, `persist`, `control` or `detail`, but nothing else.
- If two parents define the same port differently, the type is rejected. Inheriting the same port twice from one shared ancestor is fine.
- A type also has the tags of its parents, so a search for `light` finds `acme.Lamp` if it extends `Lamp`.
- A `Switchable` has the call `toggle`. The SDK handles it by setting `ins.on`, unless the program does something else.
- Prefer small parents that describe one ability (`Switchable`, `AudioSource`) over large ones.

### 4.4 Versions

The version changes only when existing clients would break.

| Change | Version |
|---|---|
| Add an in or out **with a default**, or a stream | same |
| Add an event or call | same |
| Add an optional call argument with a default | same |
| Change a description, label, icon or tag | same |
| Add an in or out without a default, or a required call argument | new |
| Rename or remove a port, or change its type, range, default or direction | new |
| Change the data of an event or the result of a call | new |
| Change `extends` | new |

An object can offer `Lamp@1` and `Lamp@2` together while clients move over.

### 4.5 Publishing types at run time

Any approved device can register a type. Sharing *objects* of that type is what needs approval (section 12). The hub compares the definition with what it already has:

| The definition is | Result |
|---|---|
| new | stored |
| identical to the stored one, or lacks only ports that could be added without a new version | accepted, nothing changes |
| the stored one plus compatible additions | merged, and clients using the type are told |
| incompatible | rejected with `type_conflict` and a list of the differences |

- **Old and new programs can run together.** If a lamp was built before `identify` existed, the hub lists that port as `missing` in the lamp's descriptor. Clients can check `lamp.has("calls.identify")`.
- **Leaving out a port does not remove it.** The hub cannot tell a removal from an older program, so a removal needs a new version.
- **The order does not matter.** If the new `acme.Plug@1` has an out without a default that the old one lacks, the second to register is refused, whichever it is. Otherwise the same two programs would work or fail depending on which connected first.
- **If descriptions, labels or icons differ, the shortest is used.** The hub cannot tell which is newer, and using the last one would change the text each time a device reconnects. Tags are combined.
- **Additions to a parent are checked against its children.** They are rejected if a child already uses the name.
- **Name clashes:** standard type names are reserved. Others should use a prefix, such as `acme.Lamp`.
- **Clients cannot add to standard types.** A client can register one as it is, or an older version of it. Additions come with a new version of the hub.
- **The standard types so far** are `Switchable`, `Lamp`, `TemperatureSensor`, `AudioSource`, `Collection`, `Hub`, `Devices`, `Plugins`, `Flow`, `Flows`, `Functions`, `SharedValues`, `Recorder`, `ModelProvider`, `Harness`, `Agent`, `Session`, `AskAgent`, `Tool`, `SessionManager`, `Instructions`, `Skill`, `AgentFiles`, `OutsideAgent`, `AudioSink`, `AudioStation`, `SpeechModel`, `SpeechToTextModel`, `TextToSpeechModel`, `Voice`, `Voices`, `SpeechToText` and `TextToSpeech`.
- **During development,** `hub --dev` allows an incompatible replacement if no other client is sharing objects of that type.

Types other than the standard ones normally live in the hub's memory only. Clients register them again when they reconnect.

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

The question is always: *can every value from this out be used by that in?* It works like assignment in TypeScript and compares structure, not names.

| From | To | Allowed |
|---|---|---|
| a type | the same type | yes |
| any value type | `any` | yes |
| `any` | a specific type | no, use a Convert operator |
| `integer` | `number` | yes |
| `enum` | `string` | yes |
| `enum` | `enum` | if the target has all the options |
| `struct` | `struct` | if all required target fields are present and match; extra fields are ignored. A field with a default is not required, but if the source may leave it out, it does not satisfy a required one |
| `list`, `map` | same kind | if the items match |
| `ref` of `Lamp@1` | `ref` of `Switchable@1` | yes, when the first extends the second |
| `audio`, `video` | same type | yes; formats are agreed when the stream opens |
| `bytes` | `bytes` | unless both have a `mime` and they differ |

- **Units** must be equal if both ports have one. Nothing is converted silently.
- **Ranges** do not prevent a link. A value outside the target's range is refused, the in keeps its previous value, and the link shows the problem. An editor should warn when the ranges differ.

### 5.3 Generic ports

`any` is not enough for an operator such as Fallback. If its ins and out were all `any`, the out could not be linked to a lamp, because the type would be lost.

Such operators use a **type variable**, written with `$`:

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
- `T` takes the unit of the linked port, but not its range. Otherwise an operator linked to a sensor with the range 0–100 would refuse values from a second source that goes to 120.
- Linking an out to an in of type `any` does not decide `T`, since `any` accepts everything. A Fallback linked to a Log can therefore still be linked to a lamp.
- A `$T` port cannot have a default in the type, because the type of the default would be unknown. Each object can still be given a value.
- In version 1, a type variable can stand for a value type but not for a stream.

So use **`any`** when the type does not matter (Log, Display), and **`$T`** when it must be the same in several places (Fallback, Select, Equals).

**Left out of version 1:** unions such as "number or string", conditions on `$T`, and any kind of computed type. These make matching hard to explain in an editor.

## 6. Values and updates

### 6.1 First the whole value, then changes

A subscriber first receives the complete value, and after that only what has changed. A change has the same shape as the value, with `null` for anything deleted:

```json
{ "dr1": { "title": "DR1", "number": 1 }, "tv2": { "title": "TV 2", "number": 2 } }
```

Changing the number of `dr1`, deleting `tv2` and adding `dr2` is sent as:

```json
{ "dr1": { "number": 3 }, "tv2": null, "dr2": { "title": "DR2", "number": 2 } }
```

This is the existing standard JSON Merge Patch (RFC 7386). Its two known limitations are handled like this:

- **`null` cannot be stored as a value.** This fits MiXion, where `null` and "not set" already mean the same.
- **A list is always replaced as a whole.** Collections that change one entry at a time should therefore be a `map`. If the order matters, give the entries a field to sort by, like `number` above.

**Details**

- The SDK works out the change itself when the owner calls `set(newValue)`. An owner that knows what changed can call `patch(change)` instead.
- If a change would be larger than the whole value, the whole value is sent.
- Every value change and event has a **sequence number** and a **time**. The owner numbers them per port. Numbering starts again when the owner restarts, so each start also gets a random `run` id. Times are in hub time, which the SDK adjusts for.
- After a reconnect, the subscriber gets the whole value again.
- For a slow client, the hub combines waiting value changes into one. A subscriber may therefore see sequence numbers skip.
- **Events are never combined or skipped.** A client that falls too far behind is disconnected with `too_slow`. Log lines must therefore be events or a `records` stream, not values.
- Ins work the same way, so two people can edit different parts of the same struct or map. If they change the same field, the last change wins.

### 6.2 Stale values

Every value has a `stale` flag. When the object behind a value goes offline, the last value is kept and marked stale. The flag follows the value through links.

An operator's out is stale if any in it depends on is stale. If something else should happen, the flow uses a **Fallback** node, which replaces a value that has been stale for a given time. This keeps the fallback visible in the diagram, instead of hidden in a link setting.

### 6.3 Long lists

Changes are cheap, but the first complete value is not: 5,000 titles at 300 bytes each is 1.5 MB per subscriber. **The provider decides** how to offer a list:

| Provider offers | Suits | Example |
|---|---|---|
| a `map` out | up to a few hundred entries | TV channels, playlists, lights in a room |
| a collection, read in pages | more than that | Plex library, photo archive |
| a collection with live pages | providers that can track changes | a list of open tasks |

The hub refuses values above a configurable limit, 1 MB to begin with.

Objects with large lists extend this standard type:

```json
{
  "name": "Collection",
  "version": 1,
  "outs": {
    "count":    "integer",
    "revision": "integer",
    "live":     { "type": "boolean", "default": false }
  },
  "calls": {
    "query": {
      "args": {
        "search": { "type": "string", "default": "" },
        "sort":   { "type": "string", "default": "" },
        "cursor": { "type": "string", "default": "" },
        "limit":  { "type": "integer", "min": 1, "max": 200, "default": 50 }
      },
      "result": {
        "items": { "type": "list", "items": "any" },
        "next":  "string"
      }
    },
    "get": { "args": { "id": "string" }, "result": { "item": "any" } }
  }
}
```

- `next` is a cursor: a marker for where the next page starts. Unlike page numbers, it does not skip or repeat entries when others are added. It is empty on the last page.
- `revision` changes whenever the content does.
- `live` tells whether the provider can send changes to a page.

**App developers do not need to know the difference.** They open a page through the SDK, which keeps it up to date:

```ts
const page = openPage(library, { search: "alien", limit: 50 });
page.subscribe(items => render(items));
```

If the provider has no live pages, the SDK reads the page again when `revision` changes. Version 1 works this way for all collections.

Live pages come later, as an added `watch` call with the same arguments as `query`. It returns a temporary object with the page in a `map` out, so changes are sent as described in 6.1. The provider removes the object when its last subscriber leaves. Adding the call does not change the version of `Collection`.

### 6.4 History

The core defines how to **ask** for history. **Storing** it is done by others. This keeps the hub small, and a busy log cannot slow down a light switch.

```ts
await port.history({ last: 100 });      // the latest 100
await port.history({ from, to });       // a period, in pages with a cursor

for await (const entry of log.events.line.follow({ last: 100 })) {
  print(entry);                         // 100 earlier entries, then live
}
```

**Who answers**

1. The **Recorder**, if it records the port.
2. Otherwise the **owner**, if it has history of its own. Home Assistant does, for example, and the SDK can keep the latest entries in memory: `hub.share("Program@1", { keep: { "events.line": 1000 } })`.
3. Otherwise the answer is `no_history`.

The Recorder is only a role: any client with the `record` permission can fill it, so it can be replaced by another database later. Home Assistant answers for its own entities only. If you want to keep those for longer than Home Assistant does, let the Recorder record them too.

An owner that can find out what its ports were earlier says how when it shares the object. It only gives the moments of a period, and the SDK makes the pages:

```ts
hub.share("TemperatureSensor@1", {
  history: async (port, { from, to, last }) => [{ time: 1765627200000, value: 21.5 }],
});
```

- The moments are in order, and a gap is `{ gap: true, from, to }`. `undefined` means that there is no history of the port.
- `to` is always there. Without `from`, the owner chooses how far back it looks, and `last` tells how many are wanted. With `last: 1`, that is the value that was true at `to`.
- These entries have a `run` of their own, since the live ones are numbered by the program. `follow` may therefore give the last value twice.

A client that fills the role tells the hub which ports it has history for (`history.provide`, 13.2). If it answers `no_history`, the owner is asked. Discovery shows these ports as `recorded` (7.1), so an editor knows where there is a graph to show.

The client does not need to know which one it was. The request goes to the hub, which checks that the client has `read` permission for the port before passing it on. The Recorder can therefore not be used to get around permissions.

**What an entry looks like**

```json
{ "run": "k3f9", "seq": 8, "time": 1765627200000, "value": true }
```

Values are always returned whole, not as changes. A period in which nothing was recorded is returned as a gap, so a graph does not draw a line across it:

```json
{ "gap": true, "from": 1765627200000, "to": 1765630800000 }
```

**Periods**

- `from` is the first millisecond of a period, and `to` is the first one after it.
- `last` gives the latest entries in the period. `{ last: 1, to }` is therefore the value that was true at that time, which a graph needs where it begins.
- Gaps are cut off at the ends of the period, and the time after now is never a gap.
- Pages are small, so that a large answer does not delay other traffic. The next page is read with the same query and its `cursor`.

**`follow`** joins history and live data without losing or repeating anything. Reading the history first and subscribing afterwards could miss entries in between. The SDK therefore:

1. subscribes, and holds back what arrives
2. reads the history up to that point
3. delivers the history, then the live entries, using `run` and `seq` to remove duplicates

**History is not a `Collection`.** Both are read in pages with a cursor, but a collection is searched and sorted and its entries can change, while history is read by time and only grows.

### 6.5 Recorder

The Recorder is an ordinary client that subscribes to selected ports and stores what it receives, to begin with in SQLite. It stores values, events and `records` streams, but not audio or video.

What to record is described by rules. A rule selects one port, or every port that matches a type and labels:

```json
{
  "temperatures": {
    "select": { "type": "TemperatureSensor@1", "port": "outs.temperature" },
    "minInterval": 60,
    "keepDays": 365
  },
  "front-door": {
    "select": { "object": "esp32-a1b2c3/door", "port": "events.opened" },
    "keepDays": 30
  }
}
```

- The rules are a `map` in on the Recorder, so any editor can change them. The flow editor and Explorer can offer "Record this port" as a simple choice that adds a rule.
- `minInterval` is in seconds and applies to values only. Every event is stored.
- If several rules select a port, it gets the longest time and the shortest interval of them.
- A rule for a type does not select the nodes inside flows, which are internal objects. They can be recorded one by one.
- Limits matter: 100 ports recorded once a second give 8.6 million entries a day, which is about 200 MB.
- When a rule is removed, what it has recorded is kept until its days have passed. `forget` deletes the history of a port at once.
- The value that still holds when its days have passed is kept, since it is true until the next one.
- Recording counts as a subscription, so a recorded sensor keeps sending even when nobody is watching.
- The Recorder has only what happened while it was running. A gap is the time for which it does not know the value: while it was stopped, or the port was offline or stale. If it comes back and the port still has the same `run` and `seq`, nothing was missed, and there is no gap.
- Its type is `Recorder@1`. The out `rules` tells for each rule how many ports it selects, who made it, and if there is a problem. `ports` and `size` tell how much it does.
- Averages per hour or day, for graphs over long periods, come later.

## 7. Objects

### 7.1 Descriptor

This is all that discovery sends:

```json
{
  "id": "esp32-a1b2c3/ceiling",
  "type": "Lamp@1",
  "lineage": ["Lamp@1", "Switchable@1"],
  "name": "Ceiling light",
  "labels": { "room": "kitchen" },
  "parent": null,
  "scope": "lan",
  "online": true,
  "offlineSince": null,
  "internal": false,
  "created": false,
  "persist": false,
  "missing": []
}
```

- **Id:** the device's UID plus a key chosen by the owner. It is stable across restarts, and the hub can verify ownership because the first part must match the connected device. Without a key, the SDK generates a temporary one. A key may not contain spaces or `#`, since `#` separates the object from the port in a reference such as `esp32-a1b2c3/ceiling#outs.on`.
- **Tags and labels:** tags belong to the type ("light"), and labels belong to the object ("kitchen").
- **Parent:** groups objects, such as the channels of a mixer. This is how an object gets a variable number of parts, since the ports of a type are fixed.
- **Scope:** `local` stays in the page or process, `lan` reaches the hub, `public` may pass the gateway.
- **Internal:** left out of discovery unless the query asks for it. Used for operators inside a flow, so a search for switches does not return hundreds of them.
- **Created:** the object was made from an offer (7.2).
- **Persist:** the hub saves the object (7.3).
- **Recorded:** the ports whose history somebody keeps (6.4).
- **Disconnects:** the object is marked offline at once, with the time in `offlineSince`, and removed after 10 seconds. If the hub itself crashed, the time is when it started again, since nobody knows better. If it has links or recorded history, or is persistent, it stays listed as offline. An editor can then still show it, and its history can be read.

### 7.2 Offers: creating objects on request

Some objects do not exist until somebody needs them: a Delay operator, a chat session, a player for one Plex title. A client **offers** the types it can create:

```ts
hub.offer("time.Delay@1", { label: "Delay", category: "Time" }, node => {
  // called once for each new object
});
```

Offers can be discovered, so **an editor's palette is simply the list of offers plus the list of live objects**. Operators in a plugin appear in every editor as soon as the plugin is running.

Created objects are ordinary objects. They can be inspected, linked and monitored like any other. Their starting values are given as ins, which also serve as the node's settings. An in without a link shows an editable field.

**Removing objects:** others can remove an object that was made from an offer, and an offline object that is still listed because of its links or history, or because it is persistent. Whoever has `admin` can remove any object that is offline. If its device shares it again, it comes back. Any other object can only be removed by its owner.

Secrets such as API keys must not be ins, since others could read them. They belong in the connector's own configuration.

### 7.3 Persistent objects

Some objects hold content that somebody has made, such as a flow. An object that is shared or created with `persist: true` is **saved by the hub**, so its owner needs no storage of its own, and everything is in one backup.

```ts
const note = await hub.share("acme.Note@1", { key: "shopping", persist: true });
```

- **Saved:** the descriptor, and the values of all ins and outs except those with `persist: false`. Streams and events are never saved. They belong in the history.
- **When the owner returns,** it gets the saved values before others see the object. They replace its starting values. A restored out is marked stale until the owner sets it, since it may no longer be true.
- **Objects made from an offer are created again** when the owner offers the type. `offer` answers when they are back. An offer can also make everything created from it persistent.
- **Changes are saved about once a second.** A power cut can lose the last second.
- **Removing the object deletes what is saved.**
- Setting an in on an offline object still fails.
- The hub saves at most 4 MB for each object, and 1000 objects for each device. Something that changes often, such as a measurement, should have `persist: false` or be recorded instead.
- A hub inside a page saves nothing.

### 7.4 Another type for an object that exists

The ports of some objects are decided by somebody who uses them, such as a dashboard with a button for a flow (14.16). Its owner can give the object another type while it is shared, with `object.retype("dashboard.Office@2")`.

- **What stays:** its id, its name, the values of the ports that both types have, and everything that is linked to or receives from those.
- **A port that has gone** leaves its links behind with a problem, so that a person can see and mend them. They work again if the port returns.
- **A port that both types have** must be the same in both, or it is refused. So is a type that lacks a stream that the object has.
- **After a compatible addition to its type by its own program,** the object has the new ports at once, and this is not needed.
- The owner must be permitted to share the new type.

## 8. API

The examples are approximate. Objects look the same to their owner and to everyone else.

**Share**

```ts
const hub = createHub({ url: "wss://hub.lan" });   // no url: in-page only

await hub.defineType(lampDef);

const lamp = await hub.share("Lamp@1", {
  key: "ceiling",
  name: "Ceiling light",
  labels: { room: "kitchen" },
  outs: { on: relay.isOn },                        // if it is known, so nobody sees it without a value
});
lamp.ins.on.onChange(on => { relay(on); lamp.outs.on.set(on); });
lamp.calls.identify.handle(() => blink());
lamp.events.overheated.emit({ temperature: 92 });
```

**Discover and use**

```ts
const found = hub.discover("Switchable@1", { where: { room: "kitchen" } });

found.on("added", obj => {
  addToUI(obj.name);                                        // descriptor only
  obj.outs.on.subscribe((on, { stale }) => show(on, stale)); // values flow from here
});
found.on("removed", obj => removeFromUI(obj.id));

lamp.ins.on.set(true);
await lamp.calls.identify();
```

Discovery can filter on type, labels, tags, parent and id. `"Lamp"` without a version matches every version. `"*"` matches everything.

**Explore what is available**

```ts
hub.types.watch(def => console.log(def.name));      // types
hub.offers.watch(offer => addToPalette(offer));     // what can be created
const def = await obj.describe();                   // full definition, parents included
```

**Create and link**

```ts
const delay = await hub.create("time.Delay@1", { ins: { seconds: 5 } });

const link = await hub.link(mic.outs.audio, speaker.ins.audio);
link.on("problem", p => console.warn(p.code));
link.remove();
delay.remove();
```

**Streams**

```ts
mic.outs.audio.onDemand(({ active }) => active ? start() : stop());
mic.outs.audio.write({ sampleRate: 48_000, channels: 1, samples }, { time });   // also `start` and `end`

const stop = mic.outs.audio.listen((sound, { time, seq }) => play(sound));
for await (const { data } of mic.outs.audio.open({ maxLatencyMs: 200 })) play(data);

speaker.ins.audio.listen(play);                            // what the in is linked to
```

`text` gives strings, `records` gives values of their type, and `audio` gives samples as an `Int16Array` with their rate and channels. `video` gives pictures as `{ format, data }`, and `bytes` gives bytes. An object whose type is not known has its streams in `object.port("outs.audio")`.

**Lists and history:** see 6.3 and 6.4.

**When something goes wrong**

- A call is delivered at most once. If the connection breaks, the caller gets an error and the SDK does **not** try again, since repeating "open the garage door" could be harmful.
- Setting an in on an offline object fails with `offline`. It is not saved for later, so a lamp does not suddenly react to something from yesterday.
- Work that takes a long time should not be one long call. The call returns a reference to an object that shows progress in its outs, and has a `cancel` call.

`defineType` infers the port types in TypeScript, so known types get completion and compile-time checks. Types discovered at run time use the same handles and are checked when used.

## 9. Links

| Link | What it does | How many |
|---|---|---|
| out → in | the in **follows** the value | one for each in, unless it is `multi` |
| event → in | the in is **set once**, as if by hand | any number |
| event → call | the call is made | any number |

- The types must match as described in 5.2.
- **Event to call:** the event's data must match the call's arguments. A call without required arguments accepts any event. Two buttons can thus be linked to the `toggle` of one lamp.
- **Event to in:** the event's data must have exactly one field, and the type of that field must match. An in with `multi` combines values that it follows, so events cannot set it. A button without data needs a Send operator in between, which holds the value to send.
- An event happens once and is not repeated after a restart, so the latest one wins. With several *values* for one in, the result would depend on which device answered first. That is why an in follows only one.
- To turn a *value* into an event, use an OnChange operator.
- A link is stored in the hub. It stays after the client that made it has gone, and continues when an offline object returns or the hub restarts.
- **A linked in can still be set by hand.** The lamp in a flow can be switched off in an app, and stays off until the flow sends a new value. The link shows that it is overridden.
- Where this is not wanted, the link is made with `exclusive: true`. Setting the in directly then fails with `port_linked`, and it can have no other link.
- The hub treats all links the same. What a device does inside itself, such as a button that also controls its own lamp, is its own business.
- An out sends only when its value changes. The hub also limits the update rate per port.

## 10. Streams

**All streams are linked through the hub, but the data can take different routes:**

| Route | Data goes | Used for |
|---|---|---|
| **Relay** | source → hub → consumers | live microphones, cameras, AI tokens |
| **Direct** | the consumer fetches it from the source's URL | films, Plex, files |
| **Local** | inside one page or process | nodes that live together |

A film and a camera both have a `video` out, and a link looks the same for both. When a stream opens:

1. The consumer says which routes and formats it can use.
2. The source picks one and answers with a channel (relay) or a URL (direct).
3. If they have nothing in common, the link shows `no_common_format`. The hub does not convert media. A converter would be a node of its own.

With the direct route, the consumer can pause, seek and buffer. URLs must be temporary, because the hub's permissions no longer apply once a URL has been handed out. For a consumer in a browser, the URL must also be HTTPS.

**Only on demand:** the hub tells the owner when the first consumer appears and when the last one leaves, so a microphone or encoder runs only in between. However many consumers there are, the owner sends each relayed stream once per requested quality. A link alone is not a consumer: the source runs when the program with the linked in receives it.

**Nothing is kept.** The hub sends each piece on when it comes, and forgets it. Whoever comes later gets only what follows. What somebody must be able to see afterwards is therefore also a value or an event, such as the messages of a conversation. The Recorder can keep `records`. It is a consumer, so it keeps their source running.

**Too slow:** the hub sends nothing more to a client while more than 8 MB waits for it.
- Of `audio` and `video`, pieces are also left out when the oldest one has waited for longer than `maxLatencyMs`, which is 500 ms if nothing else is asked for. Video goes on with a frame that has `start`.
- `text`, `records` and `bytes` would be wrong with a hole, so the stream ends for this client with `too_slow`. Its other streams, and its control connection, are not affected.

**Start and end:** a piece can tell that something begins or is complete, such as an answer or a sentence. The stream itself goes on.

Today only the relay route exists. Routes, formats and quality are not asked for yet. Sound has one format (13.3), which the source chooses the rate and the channels of, and whoever receives it converts it. Video is JPEG pictures or H.264. The direct route comes with step 11 of the plan. `follow`, which joins history and new entries, does not work for streams yet.

**Measured** with `bun scripts/load-test.ts` on one machine: 300 clients, 30 streams with 200 views, and 100 recorded ports. No frames were lost. At 0.4 Mbps per view, 99% of the frames arrived within 2 ms and the hub used 17% of one processor core. At 8 Mbps, it was 3 ms and 29%. The hub used about 70 MB of memory. A real network was not a part of this.

**Objects with a selection:** if a Plex object had one `title` in, two viewers would change the film for each other. Plex therefore *offers* a player type, and each viewer or flow creates its own.

## 11. Flows

Flows belong to the flow server, not to the hub. `Flow@1` is a standard type, so any editor can show and change any flow.

### 11.1 Flow server

The flow app is a plugin (section 14) with two parts:

- **The editor** is a web app for the palette, drawing and monitoring.
- **The flow server** is a background program that runs the flows and their operators, so they continue when the editor is closed.

Each flow is a persistent object (7.3), so the hub saves it. If the flow server is down, direct links between devices still work because they live in the hub, but operators stop.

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
    "deployedBy": { "type": "struct", "fields": { "device": "string", "user": { "type": "string", "default": "" }, "agent": { "type": "string", "default": "" } } },
    "hasMandate": { "type": "boolean", "default": false },
    "status":   { "type": "enum", "options": ["stopped", "starting", "running", "problem"], "persist": false },
    "problems": { "type": "map", "items": "string", "persist": false }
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
- Deploying first checks the whole flow. If something does not match, the active flow keeps running and the problems are listed. Deploying a stopped flow also starts it.
- **Problems are listed by place,** such as `nodes.lamp` or `links.l1`. The draft is checked all the time, and its problems have `draft.` in front.
- Only nodes that have changed are restarted. A timer in an unchanged node continues.
- A missing device does not stop a flow. The status becomes `problem`, and the flow recovers when the device returns.
- Operator state, such as a running timer, is lost if the flow server restarts. Version 1 accepts this.
- **A node that the hub saves (7.3), such as a conversation, is kept** when the flow server or its plugin restarts, and when the flow is stopped. It is removed when its node is removed and the flow is deployed, or when the flow is removed. If somebody removes the object itself, the node gets a new one.

**Moving flows.** A flow can be exported to a JSON file, and imported as a new flow on the same hub or another one. The file has the draft, the names and types of the devices that it uses, which plugins it needs and, if chosen, the code of its functions and scripts.

- **Code:** exporting and importing it both need the permission `code`. Using what is on the hub already does not. The code is included unless somebody chooses not to, with a reminder to check it for passwords. It is shown before it is imported.
- **The same name:** if the hub has the same code already, it is used, also if it got another name in an earlier import. If it has other code with that name, the new one gets another name, unless somebody chooses to make it a new version.
- **Devices:** somebody else has other devices, so the import asks which of them to use instead, and lists those that fit the links. This can also be left for later.
- **What is missing** is a problem in the draft, and the import tells which plugins have it.

### 11.4 Operators

Operators are MiXion objects, offered by the flow server. They come in packages, such as logic, math, time and ai, and their types are named after the package: `time.Delay`. The built-in packages have the same format as those from plugins. The first set is: Constant, Compare, Equals, And, Or, Not, Select, Delay, OffDelay, Timer, Time of day, OnChange, Scale, Convert, Fallback, Initial, Start, Send, Text, Text box, Show, Collect and Log. Tool for agents came later (14.7).

**Collect** keeps the latest values in a list, for a graph or a calculation. Its out `points` has the time of each value, and `values` has the values alone. The setting `most` is how many there can be, and the oldest one goes first. A value is added each time it changes, or with `every` after a number of seconds. The list is empty after a restart. The whole list is sent each time, which suits sensors, but not many values in a second.

**Time of day** is on between two times, such as from 22:00 to 6:00, every day, on weekdays or at weekends. A night belongs to the day that it begins on. It uses the clock and time zone of the machine that the flow server runs on.

**Text** puts values into a text, such as "It is {a} degrees outside", and can send it as an event with the field `text`. That is what a conversation wants as a question (14.7). It has room for four values, `a` to `d`, and gives nothing while one that it uses is missing.

**Values at startup.** A link does not pass on a value that has never been set, so a lamp keeps its state when a flow starts. Three operators give a value to begin with:

| Operator | What it does |
|---|---|
| Constant | always has the same value |
| Initial | has a first value until its in gets one, and follows the in after that |
| Start | sends an event when the flow starts, but not when changes are deployed to a flow that runs |

Start and Send together set an in once at startup. If the in also follows a sensor, use Initial instead, since the sensor may answer first.

**Settings** are ordinary ins. A changed setting is used without restarting the node.

**An operator with `run` also gets the hub,** as `run(node, { hub })`, for what its own ports cannot tell, such as the history of what is linked to it. Operators are trusted with that (11.5).

**How operators compute:**

- An operator computes again when any of its ins changes.
- If an in it needs is `null`, the out is `null`.
- A loop is refused when deploying, unless it passes through an operator with the tag `delay`, such as Delay. A Tool for agents has it too: a flow begins and ends there, and an answer never starts the flow again. Operators and shared values (11.9) count as a part of a loop. A device can be linked to itself, as in a thermostat.
- Log uses `follow`, so it shows earlier entries first and then live ones.

**Functions and scripts** contain code written by the user. Their ports and their code are written in the editor, and each registers its own type, such as `function.Average` or `script.HallLight`. They are in the palette, and all flows can use them, like any other node. TypeScript comes first. Python comes later, with a runner of its own.

- Each port can say what it is for. People see it when the mouse is over the port of a node, as for all other nodes.
- A **function** computes its outs from its ins, like most operators.
- A **script** runs once, when the node starts, and says what the node does: it listens to ins and calls, sets outs and sends events. It can remember things and use timers, which end together with the node.

```ts
let timer;
ins.motion.onChange((motion) => {
  clearTimeout(timer);
  if (motion) outs.on.set(true);
  else timer = setTimeout(() => outs.on.set(false), ins.seconds.value * 1000);
});
calls.fade.handle(({ level, seconds }) => events.fading.emit({ level, seconds }));
```

- The code has `ins`, `outs`, `events` and `calls`, which work as in the SDK. `setTimeout` and `setInterval` belong to the node, and `onStop` is told when it ends. After that, using a port fails, which also ends a loop that waits.
- Names start with a capital letter. A function and a script cannot have the same name.
- A new one is placed in the open flow at once.
- Calls and events can have any number of named values.
- If a part of the code fails, it is a problem of the node until the same part succeeds. The outs of a function are then `null`.
- A function or script can only be removed when no flow uses it.

**Versions.** All nodes follow the same rule, whether they are built in, come from a plugin or were written in the editor: **a node keeps its version until somebody chooses another one.**

- A node shows its version, and tells if there is a newer one. It can then be updated alone, or everywhere, which means all nodes with that type in all flows.
- Saving a function or script makes a new version. If it was opened from a node, that node gets the new version, and no others.
- An update changes the draft, and is used after a deploy. Settings that the new version does not have are removed.
- Old versions that no flow has are forgotten when the flow server starts, so that undo works until then.

**Who may write code:** only identities with the permission `code` (12.3) can see, change or import the code of functions and scripts. Everybody who may edit flows can use those that are there. A flow contains only their names, and not their code, since everybody who may edit flows could otherwise run code. The flow server shares the code through an object with the standard type `Functions@1`.

### 11.5 Trusting operators

In version 1, operators and function blocks run inside the flow server's process. They can then do everything the flow server can, so **installing an operator package or writing code means trusting it completely**. Installing needs `admin`, and writing code needs `code`. Until code runs in a process of its own, `code` gives nearly the same power as `admin`, because the code can read files and keys.

**A flow may do what the one who deployed it may do** (12.3), so that the flow of a guest cannot open a lock. Each flow has a mandate from them, and its links, its nodes and the agents in it use that.

- **It is checked when somebody deploys.** They need `read` for what the flow reads, `control` or `edit` for what it sets and calls, and `create` for its nodes. Otherwise the active flow goes on as before, and what is missing is told by place, like other problems.
- **Later, it is checked each time.** If the one who deployed the flow loses a permission, what needs it stops, and the flow shows the problem. It goes on when somebody else deploys it. The same happens if their device is removed.
- **To start and stop a flow needs only `control`,** and it still has the permissions of the one who deployed it.
- **Flows from before this** have the permissions of the flow server, which are `control` and `edit` for everything, until they are deployed again. The flow editor says so.

Code in a function or a script is not limited by this, since it runs inside the flow server.

Later, each flow and each operator package can run in a process of its own, with its own key and permissions. An endless loop then stops only one flow. Because they only use the normal MiXion API, they will not need to change.

### 11.6 Flows as nodes, later

A flow could have ports of its own and be used as a node in another flow. `Flow@1` leaves room for this: such a flow would register its own type that extends `Flow@1`, with the chosen ports added.

### 11.7 Controls on nodes

A flow can be tried and used in the editor, without opening the Inspector. A type marks the ports that a node should have a control for with `control: true` (4.1), and the editor chooses the control from the kind of port and its type:

| Port | Control |
|---|---|
| a call without arguments | a button |
| a call with one text | a field, where Enter makes the call |
| a call with other arguments | a field for each, and a button |
| an in | the same control as in the Explorer. It is set at once, and is not a change of the draft |
| an out | its value, with room for a long text. A time to come is a countdown |

- **A control only uses the ports of its object.** What somebody presses can also be done by a link, a program or another browser, and everybody sees the same. The flow goes on with it when the page is closed, so nothing that a flow depends on is kept in the page.
- **Every type can do this,** also those from plugins, without any code for the browser.
- **They work when the flow runs.** What is only in the draft has no object yet.

Some operators are made for it:

| Operator | On the node |
|---|---|
| Text box | a field. What is written becomes its out `text`, and is sent as the event `entered` |
| Start, Send, Text | a button that sends the event now |
| Show | the value that it passes on, also a long text |
| Log | the latest values |
| Timer | the time that is left, and buttons to start and stop it |

### 11.8 How a plugin shows its own nodes

Standard controls are enough for most nodes. A graph, a dial or a picture needs code in the page. A plugin has it in its part `controls` (14.1), which exports what it has made for each of its types:

```ts
export default defineControls({
  "acme.Dial@1": {
    body: {
      height: 120,
      show({ area, node }) {
        node.watch("outs.level", (level) => (area.textContent = `${level} %`));
      },
    },
  },
});
```

- **`body` is an area below the ports and the standard controls.** The plugin gets an empty element, and can fill it with any library, or none. Standard controls stay, so a port that the area has a control for is not marked with `control`.
- **The size is known before anything is drawn,** since the editor places nodes and links by it. `height` and `width` are the least that it needs, and people can make a node larger (11.2).
- **`node` has only the ports of its own object:** `watch` for ins and outs, `on` for events, `set` for ins, `call`, and `listen` for streams. Watching and listening end when the area goes away.
- **A stream runs while somebody listens,** so a control should only do so while it can be seen. `showVideo` draws the pictures of a `video` stream in an element, and `Speaker` plays the pieces of an `audio` stream. As in 11.7, nothing that a flow depends on is kept in the page.
- **The ports come from the type, and never from the page.** Links and flows also work when no browser is open.
- **The same code is used in the Explorer,** where the area is wider, and later on dashboards.
- **A mistake is shown in the area.** The rest of the node and the editor go on. Code that never ends can still stop the page.
- **It is not in a sandbox.** It runs in the page once the plugin has been approved, and can do what the browser may do. Administration says so before the approval.
- The Host makes it into one file with everything that it uses, so a plugin needs no build. An editor that is open uses a new version within 10 seconds.

The node **Graph** is made in this way, with D3. It draws what is linked to three ins:

- **`numbers` gives one line for each link,** such as from five sensors. The line is called what the object is called, or the port if all lines are from one object. With several lines, their names, colours and latest values are above them.
- **`points`** is a list with the time of each value, such as from Collect, and is drawn as a line too.
- **`values`** is a list without times, and is drawn if there is nothing else.

**The lines of `numbers` begin with what happened earlier.** The node asks for the history (6.4) of what is linked to it, for the last 24 hours or what is chosen in `hours`. The Recorder answers if it records the port, and otherwise the owner, such as Home Assistant or Energinet. If nobody knows, the line begins now.

- The history is read when somebody looks at the graph for the first time. If it cannot be read, it is tried again for a few minutes, since the Recorder may start later than the flow.
- A value is true until the next one, so a line goes on until now. There is a hole where nobody knows what the value was.
- The lines are in the out `lines`, which pages draw. It has at most 600 points for each line. Where there are more values, the lowest and the highest of each short period are kept. It is only worked out while somebody receives it, and at most once each second.
- A line keeps its colour when others are added or removed. There are eight colours, and lines after that are grey.
- All lines have the same axis. Things that are measured in different units, such as °C and W, should have a graph each.

The node **Screen** shows the `video` that is linked to it, with the time of the picture. It receives only while its in `on` is true and the node can be seen in a page, so a camera rests otherwise. A flow can turn it on, such as when somebody rings at the door.

**Screen also plays the `audio` that is linked to it,** in the page that shows it, so it does not take the speaker that a voice uses. Sound is off in each page until somebody presses "Sound" on the node, since browsers allow none before that, and several pages can show the same node. It comes only while the picture does. If it falls more than half a second behind, some of it is left out.

Later, a plugin may change more of a node than the `body`, with a template for the whole node. The editor will still draw the ends of links.

### 11.9 Shared values

A flow only knows its own nodes. A **shared value**, such as "Somebody is home", is how flows tell each other something. One flow works it out, and others use it. It is an object on the hub, so dashboards, agents and the Explorer use it too, and its history can be recorded.

- **It is made in the editor,** with a name and what it is: on or off, a number, a text, a choice or a colour. A number can have a unit and a range. It is then in the palette, under Shared values.
- **Each has a type of its own,** such as `shared.SomebodyIsHome@1`, with the tag `shared`. Its in and its out have the right kind, unit and choices, and links are checked as usual. What it is cannot be changed later. The name can.

| Port | What it is for |
|---|---|
| in `value` | a link from any number of flows, or a control |
| out `value` | what it is now |
| call `set` | set it once, with an event such as from Send |
| call `toggle` | only if it is on or off, such as for a button |
| call `rename`, out `saidLast` | details, which nodes leave out |

- **The latest change counts,** whichever flow, device or person makes it. An ordinary in refuses a second link, since two flows would otherwise decide over the same lamp without knowing it. The in of a shared value therefore has `multi` (9), and the flow server decides what it means.
- **Only a change counts.** After a restart, everything that is linked to it tells its value again. The flow server has saved what each of them said last, in `saidLast`, so this does not replace a newer value. A value that is missing or `stale` changes nothing.
- **It begins** as off, or as the first choice. A number, text or colour has no value until it is set.
- **It is kept** by the hub, also when nothing uses it, until somebody removes it. Flows that use it then have a problem.
- **A loop through a shared value is refused** within one flow, also when the value is on the canvas twice. A loop through several flows is not found yet.

The flow server makes them, through an object with the standard type `SharedValues@1`. Its call `make` needs no permission besides the one to use that object, so an agent can be allowed to make them too.

### 11.10 Flows that an agent makes

Somebody writes "Help me make a flow that …" or "Help me make a function node that …" in Chat, and an agent makes it. The in `flows` of the agent (14.7) decides what it may do:

| `flows` | Tools |
|---|---|
| `off`, which it is from the start | none |
| `read` | `flow_nodes` finds devices and kinds of nodes by words, with their ports. `flow_read` lists the flows, or reads one |
| `draft` | also `flow_draft`, which makes a flow or changes the draft of one, `flow_deploy` and `flow_code` |

- **A draft does nothing.** To deploy is a tool of its own. It always asks a person, and shows which devices the flow can change, and what is new, changed and removed. Nobody can answer "always" to that.
- **What somebody said yes to is what is deployed.** The call `deployDraft` of `Flow@1` is given the draft that was shown, and refuses if somebody has changed it since.
- **People and agents change the same draft.** The call `changeDraft` is given what the agent has read, and refuses if it is not like that any more. The agent must then read it again. Moving a node does not count as a change.
- **The rules of the agent count in flows too.** They are checked by our code, for everything that it adds: it can only use devices that it may read, and only link to those that it may change. A setting that chooses an object is checked in the same way. With `ask`, the question before the deploy is enough. What people have put into the flow stays, and an agent sees that there is a device which it may not use, but not which one.
- **It cannot use nodes with the tags `ai` or `system`,** such as an agent or a flow, which could have more rights than itself. Those that work with sound are allowed.
- **Our code places the nodes,** from left to right as the links go. Those that were there are not moved.

**From the flow editor,** "Help me change this flow" opens a new conversation in Chat, at `#/chat/flow/plugin-flow/hall`. The message is begun with the name and the id of the flow, and the person writes the rest. An agent that may make drafts is chosen, if there is one.

**Functions and scripts.** When no kind of node fits, the agent can write one. It is the person who saves it, with their own permission `code`, and not the agent. A harness does not have that permission, since code can do everything that the flow server can.

- The request has the code and the ports, and Chat shows them. "Save it" saves the function from that browser, and the answer to the agent is its type, such as `function.DewPoint@1`.
- A function can be tried first, with values that the person chooses. The call `try` of `Functions@1` runs it once, without saving it. A script cannot be tried, since it goes on for as long as its node.
- The agent gets mistakes in how the code is written at once, before anybody is asked.

**What a model is told.** The tools explain themselves, a short text tells the order to use them in, and the skill `make-a-flow` has complete examples. It comes with `packages/agent`, and agents with `draft` always have it. The tests make the flows in the examples, so they always work.

**The object `Flows@1`** of the flow server has the out `kinds`, which are the types that nodes can have, and the call `make` for a new flow. The hub only shows offers to those who may create objects, and a harness may not. It has the tag `system`, so agents cannot use it without the tools.

Programs outside MiXion (14.10) do not have these tools yet.

## 12. Identity and permissions

### 12.1 UID and key

- The **UID** says who a device claims to be. It can be a MAC address or another fixed number. Browsers cannot read their MAC address, so they generate a random UID and store it.
- The **key** proves it. It is a random secret that the hub gives to the device once, when it is approved.

UIDs are not secret. They are part of object ids, and other clients can see them.

A random key is used instead of a JWT because permissions are then looked up in the hub on each connection. They can be changed or withdrawn at once, while a JWT is valid until it expires. The hub stores only a hash of each key.

Browsers keep their key in localStorage. Other programs keep it in a file in `~/.mixion/keys`, or in the folder that `MIXION_KEYS` names. A program that the Host starts gets its key from there.

### 12.2 Approval

1. A device connects with an unknown UID and says which types it wants to share and use.
2. The hub shows it as waiting, with a short code that the device also displays or logs.
3. The administrator compares the code, chooses a profile for a browser (12.4) or adjusts the permissions, and approves.
4. The hub sends the key. The device stores it and uses it from then on.

A known UID with a missing or wrong key must be approved again. A reflashed lamp gets its links back this way, but nobody can take over its identity.

The first administrator is the browser that enters the setup code printed by the hub on its first start. If that browser is lost, `bun mixion start --setup` gives a new code.

The administrator sees and approves devices through an object of the hub, `hub/devices`, with the standard type `Devices@1`. Only identities with `admin` can see or use it, so `read: ["*"]` does not include it.

- A refused device is not listed again for an hour. It would otherwise ask again at once, each time it reconnects.
- The last device with `admin` can neither be removed nor lose that permission.
- When a device is removed, the links that it made stop working, because it no longer has the permissions they need. They stay listed and show why.

### 12.3 Types are free, sharing is approved

A type definition is only a description and needs no approval. But a type name is also a claim: without a check, anything on the network could share a `ChatService` and receive people's prompts, or share a fake `DoorLock`. Permissions are therefore given per device and type:

```json
{
  "uid": "esp32-a1b2c3",
  "name": "Kitchen controller",
  "share":   ["Lamp"],
  "read":    [],
  "control": [],
  "create":  []
}
```

| Permission | Allows |
|---|---|
| `share` | share objects of a type, or offer it |
| `read` | discover objects, read values, events, streams and history |
| `control` | set ins, make calls |
| `edit` | set the ins and make the calls that change what something is, see below |
| `create` | create objects from an offer |
| `act` | do the same with objects of a type as somebody who has asked for it, see below |
| `record` | answer history requests for other devices' ports |
| `code` | see, change and import the code of functions and scripts (11.4), save those that an agent has written (11.10), and change the skills of AI agents (14.7) |
| `system` | let an AI agent change files and run commands on the machine (14.7) |
| `admin` | approve devices and plugins, change permissions; includes `code` and `system` |

- If a device later wants to share another type, that request waits for approval. Compatible additions to an approved type do not.
- Patterns such as `homeassistant.*` can be used for connectors with many types.
- A link needs `read` on the source and `control` on the target. Links are checked again when permissions change.
- Objects without `read` permission do not appear in discovery.
- `record` is a permission of its own because a device that has it could present false history. It also needs `read` for what it records.
- Permission for a type includes the types that extend it. If a type has several parents, **every** type in its lineage must be related to a permitted one. Otherwise, a device allowed to share `Lamp` could define a type extending both `Lamp` and `DoorLock`, and get in that way.
- **Sharing is stricter.** Anybody can define a type, so `share: ["acme.*"]` is not enough for an `acme.Thing` that extends `DoorLock`: each parent must be permitted as well. The exception is a parent that comes with a permitted standard type, since nobody can change those. Permission for `Lamp` therefore includes `Switchable`.
- Removing an object that was made from an offer needs `create`. Removing another offline object or a link needs `control`, for a link on its target. With `admin`, any offline object can be removed.
- The hub checks all values, arguments and message sizes. Owners can rely on what they receive matching the type.
- **Owners are told what a caller may do.** The hub cannot know what a call leads to. With each call, the owner therefore gets `may`: which of `record`, `code`, `system` and `admin` the caller has. A harness uses this to decide who may say yes to a command.

**To use and to edit are two things.** Somebody may press the buttons of a dashboard without being allowed to change its tiles. A type marks such an in or call with `edit: true`, and it then needs `edit` instead of `control`. Examples are the tiles of a dashboard, the nodes of a flow, the scenes and members of a group, the settings of an agent, and what the Recorder keeps. To start and stop a flow is use, and to deploy it is to edit.

- A type that extends another cannot take the mark away. To add or remove it on a port that exists is not a compatible change.
- A link to such an in or call needs `edit` too.
- Identities from before `edit` existed have it for what they could `control`.

**Acting for somebody.** An agent acts on behalf of whoever asks it. The hub checks this, so that it does not depend on the harness or the model:

1. When somebody calls an object of a device that has `act`, the hub adds a `pass` to the call. It stands for the one who called.
2. The device sends the pass along when it sets, calls, creates or removes something. The hub then permits it only if the one who asked may do it, **and** `act` includes the type.
3. The pass ends with the answer to the call, unless the device says that it needs it for longer. It then ends when the device says so, or when its connection does.

- **The permissions are looked up each time.** If somebody loses one, it counts at once.
- **A device cannot act for somebody who has not asked it,** since it has no pass.
- **What a harness may do by itself** is still decided by `control`, which is only model servers for Pi. `act` is the limit for all of its agents: it can include lamps but not locks. Within that, each agent has rules of its own (14.7).
- **The owner sees who is behind it.** `by` is the one who asked, and `through` the device that acted. The log has both.
- **An object cannot pass it on.** An object that is called with a pass does not get one itself, unless its device also has `act`.
- **To read** is not checked in this way. The harness asks the hub what the one who asked may see, with the op `may`, and leaves out the rest.
- **The permissions that an owner is told about,** such as `system`, are those that both the one who asked and the device have.

**Mandates.** A flow goes on when nobody asks any more, also after a restart, so it needs something that lasts. While somebody asks a device for something, the device can turn their pass into a mandate for one of its own objects, such as a flow. It can then do things for them in the name of that object.

- **Only whoever asks can give one,** and only to an object of the device that they ask. A new one replaces the one before.
- **The permissions are looked up each time,** as with a pass, and `act` of the device is the limit.
- **Links that are made with a mandate** belong to the one who gave it. When it is replaced, they belong to the new one, and are checked again. When it ends, they stop.
- **What is inside the object can always be used.** The nodes of a flow have the flow as their parent, and whoever deployed the flow needs no other permission to link them.
- **It ends** when the object is removed, or when an administrator ends it. The object then has no permissions, until somebody gives it a new mandate.

**An agent with permissions of its own.** An administrator can decide that an agent does not have the permissions of whoever asks it, but a set of its own, which can be smaller or larger. It is chosen from the same profiles as for people (12.4).

- **The harness tells the hub which agent it is,** together with the pass. The hub then uses the permissions of that agent. Somebody must still have asked, and `act` of the harness is still the limit. The harness is trusted to tell the truth about this, as it is trusted to follow the rules of the agent.
- **It is a part of who is behind an action:** `by` is still the one who asked, with the agent next to it.
- **It can never have `admin`, `share`, `record` or `act`.**
- **When this is ended,** the agent acts for whoever asks it again. What it did in the meantime, such as a flow that it deployed, has no permissions any more, so that ending it never gives something more than it had.

Administration shows all mandates and all agents with permissions of their own, and can end each of them.

### 12.4 Users

Version 1 has one person, the administrator. Several users come later, and these rules make sure nothing has to be rebuilt:

- **Permissions belong to an identity, not to a device.** In version 1 every identity is a device. A user becomes another kind of identity, with the same permissions.
- **Code never asks "is this the administrator?"** It asks whether the identity has a certain permission. Roles such as family and guest are then just named sets of permissions.
- **Every action carries the identity behind it.** An object can see who set an in or made a call, and the hub's log records it (13.5).
- **`hello` has room for a user** next to the device, because several people may share one tablet. How the rights of the user and the device are combined is decided when users are added.
- **Links, flows and recording rules store who created them.**

**Profiles** are named sets of permissions. The administrator chooses one when a browser is approved, and can still change the details. Users get the same ones when they come.

| Profile | May |
|---|---|
| User | `read` and `control` everything, and so also ask agents. It may also `create` the two nodes for speech, so that it can talk with them (14.11) |
| Developer | also `edit` and `create` everything, and `code` |
| Administrator | everything |

A profile only fills in the permissions. The hub does not store its name, and nothing asks for it.

### 12.5 Internet gateway

- The LAN hub connects out to a public hub, so no port has to be opened in the firewall.
- Nothing is passed on by default. An owner can request `scope: "public"`, but the administrator must also approve the object.
- Internet clients get `read` only, unless `control` is granted for a specific object.
- Only the relay route works from outside, since direct URLs point to the LAN.

### 12.6 Certificates

Keys are sent when connecting, so connections must be encrypted. Browsers also allow microphone and camera access, and decode H.264, only over HTTPS or on localhost. The hub and the Host therefore need a certificate that clients trust. There are three ways to get one, and all give ordinary files, so a home can change from one to another.

**MiXion's own certificate** (decided on 2026-12-19, for tablets that only are used at home). It needs no domain name, open port, account or internet, but one file must be installed once on each phone and tablet.

```
bun mixion certificate                          for the address and the name of this computer
bun mixion certificate 192.168.1.10 tablet.lan  for others
```

- **MiXion is its own certificate authority.** The command makes a **root certificate**, which is the file for the tablets and lasts for 10 years, and a **server certificate**, which the hub and the Host use. They are in `certificate/` in the data folder.
- **It is used from the next start,** without any options. Until the command has been run, no other machine can reach MiXion (13.1).
- **An address is enough.** Without names, the certificate is for the address that the computer has on the network, and for its name with `.local`, which newer devices can find. The address should be reserved in the router. MiXion says so at the start if the computer no longer has it. The command can be run again with other names, and the tablets need nothing new.
- **The server certificate lasts for 90 days,** and the Host makes a new one when 30 days are left. The tablets do not notice, since they trust the root.
- **The root can only be used for a home.** Whoever has its key could otherwise pretend to be any web site to the tablets. The root therefore has a list of the names it may be used for: those that end with `.local`, `.lan`, `.home`, `.internal` and `.home.arpa`, and any other names that the command was given when the root was made. It is only for web servers, and not for programs or e-mail. Browsers check this. A name outside the list needs a new root, with `--new`, which must be installed again. Addresses are not limited, since Bun and others cannot check such a limit, and then refuse all addresses. Web sites on the internet are opened by their names, so this matters little.
- **The key of the root stays in the data folder,** and is in backups, so that a restored MiXion still works with the tablets. A backup already has to be kept where nobody else can read it.

**How a tablet gets the file.** [TABLETS.md](userguides/TABLETS.md) is the guide for people. The Host has a page for it, `https://<address>:7401/certificate`, with the file and what to do on Android, iPad and Windows. The browser warns the first time, since it does not trust MiXion yet. Somebody in the network could then give it another file, so the page asks the person to compare the **fingerprint** with the one in Administration, under System, on the computer itself.

A browser also has a button to continue in spite of the warning. It should not be used every day, since it would also accept a stranger.

**What to know:** Firefox on Android, and some apps that show web pages, do not use certificates that a person has installed, unless a setting says so. A program in Bun or Node gets the file with `NODE_EXTRA_CA_CERTS`. An ESP32 has it in its program.

**A domain name you own, with Let's Encrypt** (decided on 2026-12-19). Nothing has to be installed on the devices, so this suits guests, and apps that only trust known authorities. The router must send one port from the internet to MiXion.

```
bun mixion certificate --letsencrypt mixion.example.com --test  only tries it
bun mixion certificate --letsencrypt mixion.example.com         gets the certificate
```

1. A DNS record, added once, gives the name the public address of the home. Inside the home, the router gives the same name the address of the computer, so that devices reach MiXion directly.
2. The router sends port 80 from the internet to port 7480 on the computer. `--check-port` chooses another.
3. MiXion asks for a certificate. Let's Encrypt connects to port 80 and reads a code, to see that MiXion has the name (the HTTP-01 method).
4. The hub and the Host use the certificate, with the ports 7401 and 7421, as they use the other one.

- **The hub and the web pages cannot be reached from the internet.** Port 7480 has a small server of its own, which only runs while a certificate is made, usually for less than a minute. It knows one path with one code, and answers 404 to everything else. At other times nothing listens there.
- **Port 80 cannot be limited to Let's Encrypt.** They check from several places, and do not tell which. A reverse proxy can later have port 80, and pass `/.well-known/acme-challenge/` on to port 7480.
- **The name becomes public,** since all such certificates are listed. They cannot be for all names under a domain (`*`), which needs a DNS record for each renewal.
- **MiXion renews it** when a third of its time is left, whatever that time is, since Let's Encrypt makes it shorter in the coming years. It looks at the start and every 12 hours. Each certificate has a new key.
- **If that fails, the old one is used,** and it tries again 12 hours later. The reason is printed, and Administration warns under System when less than a quarter of the time is left.
- **`--test` uses Let's Encrypt's test server,** which has much higher limits. It shows if the name, the router and the firewall are right, and changes nothing.
- **Files:** `letsencrypt/` in the data folder has the certificate, its key, the key of the account, the names and the port. No e-mail address is given.
- **The command that was run last decides.** `bun mixion certificate` goes back to MiXion's own certificate, and tablets that have its file need nothing new.

[LETSENCRYPT.md](userguides/LETSENCRYPT.md) is the guide for people.

**A certificate from somewhere else.** The files are given with `--hostname`, `--cert` and `--key`, which are used instead of the others. This is the way for a program that answers with DNS records, which needs no open port and can make certificates for `*`. Some routers block names that point to addresses in the home, and then need an exception.

All certificates are read again every hour, so a renewed one is used without a restart.

## 13. Architecture

```
 Browser page                            LAN                        Internet
┌──────────────────────┐        ┌──────────────────┐        ┌─────────────────┐
│ components           │        │ Hub (Bun)        │        │ Public hub      │
│    ↕ direct          │        │  core            │  WSS   │  core           │
│ SDK: core + transport│──WSS──▶│  + WebSocket     │───────▶│  approved       │
└──────────────────────┘        │  + SQLite        │ (out)  │  objects only   │
 Bun program ────────────WSS───▶│                  │        └─────────────────┘
 ESP32 ──────────────────WSS───▶└──────────────────┘
```

- **Core** is plain TypeScript without any I/O: types, matching, objects, updates, links and permissions. The SDK and the hub run the same code.
- **In one page,** values are passed by reference and must be treated as read-only.
- **Storage:** the hub keeps links, devices and permissions in SQLite, along with persistent objects (7.3), and the descriptors and types of objects that have links or recorded history. Everything else is in memory. The Recorder stores history.
- **Language:** Bun and TypeScript. The protocol is language-neutral, so the hub could be rewritten in Rust later.

### 13.1 Transport

Each client has a **control** WebSocket, and opens a second one for **streams** when needed. This keeps a large video frame from delaying a button press. To open it, the client asks for a ticket with `streams`, connects once more to the same address, and sends the ticket as the first message. A ticket can be used once, within 10 seconds. When the control connection closes, the hub closes the other one too.

All relayed media uses WebSocket in version 1. On a poor Wi-Fi connection this can cause short stalls. WebRTC can be added later as another route, mainly for calls and internet video.

**Finding the hub:** the hub announces itself on the LAN with mDNS, as `_mixion._tcp`. Devices and programs can then find it without configuration, and a fixed address can always be given instead. Browsers cannot search with mDNS. They get the hub's address from the Host that served the page.

**Ports:** programs on the same machine use port 7420 for the hub and 7400 for the Host, without encryption. These ports cannot be reached from other machines. Other machines use 7421 and 7401, which are always encrypted. The hub and the Host open them, and the hub announces itself, only if there is a certificate (12.6). The hub and the Host can have several names and addresses there, and a page gets the hub's address with the same name as it was opened with.

**Reconnecting**

- The SDK reconnects by itself, and repeats what should hold for as long as the program runs: its types, objects, offers and subscriptions. Anything that happens once, such as a call, is not repeated (section 8).
- Each start of a program has a random `instance` in its `hello`. If the same UID and instance connect again, the new connection replaces the old one, which must have been lost. The same UID with another instance, such as a second browser tab, is a connection of its own.
- After a reconnect, the SDK waits 10 seconds before it reports objects, offers and links that have not returned as removed. A restart of the hub therefore does not empty every list.

### 13.2 Control messages

Control messages are JSON. `hello` gives the protocol version. The hub supports the current version and the one before it, so devices do not all have to be updated on the same day. Unknown fields are ignored.

One message per line here:

```jsonl
{"op":"hello","protocol":1,"uid":"esp32-a1b2c3","key":"...","name":"Kitchen controller","instance":"x7k2"}
{"op":"hello","protocol":1,"uid":"esp32-a1b2c3","time":1765627200000}
{"op":"type.define","id":1,"def":{"name":"acme.Lamp","version":1}}
{"op":"share","id":2,"key":"ceiling","type":"Lamp@1","name":"Ceiling light"}
{"op":"rename","id":21,"object":"esp32-a1b2c3/ceiling","name":"Hall light","labels":{"room":"hall"}}
{"op":"retype","id":22,"object":"esp32-a1b2c3/ceiling","type":"acme.Lamp@1"}
{"op":"offer","id":3,"type":"time.Delay@1","label":"Delay","category":"Time"}
{"op":"create","id":4,"type":"time.Delay@1","key":"evening.delay","ins":{"seconds":5}}
{"op":"discover","id":5,"type":"Switchable@1","where":{"room":"kitchen"}}
{"op":"added","sub":5,"object":{"id":"esp32-a1b2c3/ceiling","type":"Lamp@1"}}
{"op":"subscribe","id":6,"object":"esp32-a1b2c3/ceiling","ports":["outs.on"],"maxHz":10}
{"op":"subscribed","sub":6,"port":"outs.on","run":"k3f9","seq":7}
{"op":"value","sub":6,"port":"outs.on","seq":8,"time":1765627200000,"value":true}
{"op":"patch","sub":7,"port":"outs.channels","seq":9,"time":1765627201000,"patch":{"tv2":null}}
{"op":"stale","sub":6,"port":"outs.on","stale":true}
{"op":"event","sub":8,"port":"events.overheated","seq":3,"time":1765627202000,"data":{"temperature":92}}
{"op":"stop","sub":6}
{"op":"watch","id":14,"topic":"offers"}
{"op":"describe","id":15,"object":"esp32-a1b2c3/ceiling"}
{"op":"stored","id":20,"key":"evening"}
{"op":"remove","id":16,"object":"flow/evening.delay"}
{"op":"offer.remove","id":17,"type":"time.Delay@1"}
{"op":"set","id":8,"object":"esp32-a1b2c3/ceiling","port":"ins.on","value":false}
{"op":"set","id":18,"object":"tv/main","port":"ins.channels","patch":{"tv2":null}}
{"op":"in.stale","object":"esp32-a1b2c3/ceiling","port":"ins.on","source":"knob-1/main#outs.on","stale":true}
{"op":"in.unlinked","object":"esp32-a1b2c3/ceiling","port":"ins.on","source":"knob-1/main#outs.on"}
{"op":"call","id":9,"object":"esp32-a1b2c3/ceiling","call":"identify","args":{}}
{"op":"link","id":10,"from":"knob-1/main#outs.value","to":"esp32-a1b2c3/ceiling#ins.brightness"}
{"op":"unlink","id":19,"link":"link-4f9a"}
{"op":"streams","id":22}
{"op":"open","id":11,"object":"porch/camera","port":"outs.video","maxLatencyMs":200}
{"op":"history.provide","id":12,"object":"esp32-a1b2c3/ceiling","ports":["outs.on"]}
{"op":"history","id":13,"object":"esp32-a1b2c3/ceiling","port":"outs.on","last":100}
{"op":"result","id":13,"entries":[{"run":"k3f9","seq":8,"time":1765627200000,"value":true}],"next":""}
{"op":"error","id":8,"code":"port_linked","message":"ins.on is controlled by an exclusive link"}
```

- Both sides send requests with an `id` of their own, and get a `result` or an `error` with the same `id`.
- `subscribe`, `discover` and `watch` start a subscription. Messages that belong to it have the `id` of that request as `sub`, and `stop` ends it.
- `history.provide` tells that the client answers for the history of these ports, which needs `record`. It replaces what the client said before about the object, and an empty list ends it. The hub remembers it, so that the object stays listed when both are offline.
- The hub passes `subscribe`, `stop`, `set`, `call`, `create`, `history` and `remove` on to the owner of the object. `set`, `call` and `create` then also have `by`, which tells who is behind them, and `source` if a link did it. `by` has the `device`, and can have a `user` and an `agent`. `call` also has `may` (12.3).
- A `call` to a device with `act` has a `pass`. The device can send it with `set`, `call`, `create` and `remove`, and they then have `through` when they reach the owner. `"keep":true` in the result of the call keeps the pass until `{"op":"pass.end","pass":"..."}`. The op `may` with a `pass`, an `action` and a list of `objects` gives those of them that are permitted. For `create`, the list has types instead.
- `{"op":"mandate","object":"plugin-flow/evening","pass":"..."}` gives a mandate to one of the client's own objects (12.3). It can then send `"mandate":"plugin-flow/evening"` wherever it could send a `pass`, and with `link`. A link has `mandate` and `through` if it was made that way.
- With a `pass`, a harness also sends `agent`, the id of the agent that does it. It only makes a difference if an administrator has given that agent permissions of its own.
- `stored` gives the saved values of a persistent object to its owner, such as `{"ins.draft":{}}`. The owner asks before it shares the object. The hub saves what it gets from its own subscription to the ports.
- `rename` gives an object another name or other labels, and is only for its owner. Its id, links and subscriptions stay the same.
- `retype` gives an object another type (7.4), and is only for its owner.
- `type.changed` tells a client the whole type after it has added something to it, if it shares objects with that type. It comes before anybody can ask for the new ports.
- `watch` reports types, offers or links with `added`, `changed` and `removed`, in the same way as `discover` does for objects.
- `in.stale` and `in.unlinked` tell the owner of a linked in what happens to the source of the link. They are not used for streams.
- `open` starts to receive a stream, and `stop` ends it. The hub sends `open` to the owner when the first receiver comes, with the number of the `channel` to use, and `stop` when the last one has left. Opening an in gives what it is linked to, also when the link changes.

These are sent on the connection for streams, so that they are in order with the frames:

```jsonl
{"op":"streams","ticket":"8c1f..."}
{"op":"streams"}
{"op":"opened","sub":4,"run":"k3f9","seq":120}
{"op":"opened","sub":11,"port":"outs.video","type":"video","channel":7,"run":"k3f9","seq":120}
{"op":"closed","sub":11,"port":"outs.video","code":"offline"}
```

- The owner sends `opened` before its first frame, with the number of the frame before it. The hub passes it on to every receiver, and sends it again if the source changes.
- `closed` tells why nothing comes any more. After `offline`, there is a new `opened` when the source is back. After `too_slow`, the client must open the stream again.

### 13.3 Stream frames

Relayed frames are binary, with a 20-byte header followed by the data:

| Bytes | Content |
|---|---|
| 1 | header version |
| 1 | flags: 1 if something starts here, such as an answer or a picture that does not need the ones before, and 2 if it is complete |
| 2 | reserved |
| 4 | channel number, assigned by the hub |
| 4 | frame number, also used as the sequence number in history |
| 8 | capture time, in hub time (ms) |

Numbers are little-endian. A frame has at most 4 MB. `text` is UTF-8, and each of the `records` is JSON, which the hub checks. Frames are counted also when nobody receives them, so a hole in the numbers tells that something was missed.

Each stream quality has one channel number across the whole hub, so the same bytes can go to every consumer without being rewritten. A client that opens the same stream twice gets each frame once.

**Each piece of `audio` tells its own format,** so somebody can begin to listen at any time. The data begins with 8 bytes:

| Bytes | Content |
|---|---|
| 1 | format: 1 is samples of 16 bits. Others, such as Opus, get other numbers |
| 1 | channels, 1 to 255 |
| 2 | reserved |
| 4 | samples per second, for each channel |

The samples follow, one for each channel and then the next for each, in the order of WAV files: left, right, centre, low, left and right behind, left and right at the side. A piece may have no samples, such as one that only tells where speech ends. 20 ms in each piece is usual.

**Each piece of `video` tells its format too.** The data begins with 4 bytes, and the picture follows:

| Bytes | Content |
|---|---|
| 1 | format: 1 is a whole JPEG picture, and 2 is H.264. Others, such as H.265, get other numbers |
| 3 | reserved |

The size is in the picture itself. A JPEG does not need the ones before, so its frame always has `start`, which the SDK sets.

**H.264 is one picture in each piece,** in the form with start codes (Annex B) and in the order it is decoded, without B-frames. A picture that does not need the ones before has its SPS and PPS just before it, and its frame has `start`, which the SDK also sets. Whoever comes later, or has missed pieces, begins at the next one, so a camera should send one at least every 2 seconds. A browser shows it with WebCodecs.

The cases in `packages/protocol-tests/frames.json`, `sounds.json` and `pictures.json` show how frames, sound and pictures are written.

### 13.4 Error codes

`type_unknown`, `type_conflict`, `object_exists`, `not_found`, `offline`, `not_implemented`, `invalid_value`, `value_too_large`, `port_linked`, `link_mismatch`, `no_common_format`, `no_history`, `denied`, `awaiting_approval`, `too_slow`, `timeout`, `failed`.

`failed` means that the owner could not do what a call asked for. The message says why. The other codes mean that the request did not get that far.

### 13.5 The hub as an object

The hub shares itself as `Hub@1`. Its outs show connected clients, traffic, warnings and version, and its event `audit` reports who approved a device, changed a permission, made a link, or controlled something. The Explorer can show this without special code, and the Recorder can store it.

It also shares `Devices@1`, which only those with `admin` can see: the devices, those that wait for approval, the mandates, and the agents with permissions of their own.

### 13.6 Backup

`bun mixion backup [folder]` copies everything that is stored: the hub, flows, approvals, settings, the files of plugins, and the history. It can be done while MiXion runs. The backup is a folder with the same files as the data folder. `bun mixion restore <folder>` puts it back, also on another machine, and never overwrites anything.

- A backup contains the passwords in the settings of plugins and what proves who a device is, so it must be kept safe.
- The code of plugins from other repositories is not in it. The backup knows their addresses and versions, and `restore` tells how to install them again.
- On another machine, the browser is not known. `--setup` gives a new setup code.

## 14. Plugins and the Host

Connectors and apps are packaged as **plugins**. The Explorer, the flow app and the Recorder use the same format, so the format is tested by our own apps.

### 14.1 What a plugin contains

| Part | What it is | Where it runs |
|---|---|---|
| `server` | a background program, such as a connector | its own process, with its own UID and key |
| `web` | a web app | the browser, served by the Host |
| `operators` | nodes for the flow editor | the flow server |
| `controls` | how its nodes look, if the standard is not enough (11.8) | the flow editor and the Explorer |

The name of the plugin's folder is its id. It is a part of the address of its web app, `/apps/example/`, and of the UID of its `server` part, `plugin-example`. All parts are optional. They are described in the plugin's `package.json`:

```json
{
  "name": "mixion-plugin-example",
  "version": "0.1.0",
  "description": "Lamps from Example Ltd.",
  "homepage": "https://example.com/mixion",
  "license": "MIT",
  "peerDependencies": { "@mixion/sdk": "^0.1.0" },
  "peerDependenciesMeta": { "@mixion/sdk": { "optional": true } },
  "mixion": {
    "api": 1,
    "title": "Example",
    "icon": "./icon.svg",
    "server": "./server/index.ts",
    "detect": "./server/detect.ts",
    "web": "./web/dist",
    "operators": "./operators/index.ts",
    "controls": "./controls/index.ts",
    "permissions": { "share": ["example.*"], "read": ["Switchable"] },
    "settings": {
      "url": "string",
      "apiKey": { "type": "string", "secret": true }
    }
  }
}
```

Administration shows what each plugin is and offers: its description, author, licence, homepage and repository from the normal fields of `package.json`, and its icon, parts, types and permissions. The icon is a file in the plugin, or the name of one that MiXion has, such as `"icon": "flow-arrow"` (14.2). No other server is contacted for it, and it is only shown once the plugin has been approved. The Host tells all this in the out `about` of its object, for those who may read `mixion.Host`. The nodes of a plugin are found by their names, so operators must be named after the plugin's id, such as `time.Delay`.

### 14.2 The Host

The Host installs plugins, starts and restarts their background programs, and serves all web apps from one address, such as `/apps/flow/`. One command starts both the hub and the Host, but they are separate programs, so a faulty plugin cannot stop the hub.

- **The administrator approves plugins in the browser.** All plugins that are there are listed, with their parts and the permissions they ask for. An approved plugin starts at once, and its `server` part gets its key without a code. If a plugin has changed since the administrator saw it, the approval is refused, and a version that asks for more permissions must be approved again. `bun mixion plugin approve <name>` does the same at the terminal, for the next start.
- **Plugins can be turned off and on again,** and their programs can be restarted. If the nodes for flows have changed, the flow server restarts too.
- **`bun run dev` uses changes while MiXion runs,** and does as little as possible. It is the same as `bun mixion start --dev`:

  | What has changed | What happens |
  |---|---|
  | a web app, or what web apps share | it is built again, and open pages load it |
  | a plugin's program, or a package that only some plugins use | only those programs restart |
  | nodes for flows | the flow server restarts |
  | how nodes look (`controls`) | open pages load it |
  | `core`, the SDK, the hub or the Host | nothing, until an administrator presses "New version: restart". Almost everything uses them, so later changes wait too |

  It uses each new commit, and not each saved file. Somebody may be working in the same folder, and half-finished code must not control a house. With `--every-save`, it uses files as they are saved, for those who write a plugin. In both cases the files are read from the folder, so a program that restarts for another reason also gets what has been saved there.
- **This needs `admin`,** since a plugin can do everything that its user account on the machine can. The Host therefore has two objects: `host/host`, which tells what is there, and `host/plugins`, with the standard type `Plugins@1`, which only identities with `admin` can see and use.
- Our own apps and operators need no approval, and cannot be turned off. The connectors in `connectors/` come with MiXion, but contact other systems, so they are approved in the same way as plugins and do nothing until then.
- **All web apps in one browser share the browser's key**, because they come from the same address. A browser is therefore approved once, not once per app. It also means that the web apps in a browser all have the same permissions. Among the devices it is called "Browser on" and the name of the system.
- **A separate process is not a sandbox.** A plugin's key limits what it can do in MiXion, but its code can still reach files and the network on the machine. Only install plugins you trust.

**Settings** are what the `server` part must know, such as an address and a token. The plugin lists them in its `package.json` with the normal value types, and the administrator fills them in where the plugin is approved.

- A setting without a default is needed. The program does not start until it has been filled in.
- The Host stores the settings in a file of its own, and gives them to the program as JSON in `MIXION_SETTINGS` when it starts. When they are changed, the program restarts.
- **Secrets**, marked with `"secret": true`, are text. They can be replaced or removed, but are never shown again, sent back to a browser or shared as ports. They are stored unencrypted, like the keys of the plugins, so whoever can read the data folder can read them.
- **A setting can be several things with the same fields,** such as servers that each have a name, an address and a key. It is a `map` of a `struct`, where fields can have `"secret": true`. Each entry has an id that never changes, which is made from its `name` when it is added. A secret is kept until it is replaced or removed, or its entry is. If such a setting has no default, at least one entry is needed.
- If a new version of a plugin no longer accepts a value, the setting must be filled in again.

**Finding values for settings.** Nobody should have to type what a program can find by itself, such as the path of a file. A plugin can therefore have a `detect` file, which exports a function that gets the settings and returns what it has found:

```ts
export default async function detect(settings) {
  return { model: [{ value: "D:/models/qwen.gguf", label: "Qwen", detail: "20 GB" }] };
}
```

- **When it runs:** after the plugin has been approved, if a setting that it needs is empty. After that, it runs when an administrator asks for it with a button, and when the settings are changed after it has looked. It is never used before the approval, since it is code like the rest of the plugin.
- **It fills in only what is empty,** and only if there is one choice. Otherwise the administrator chooses from a list, and can still type something else. What somebody has typed or chosen is never changed.
- **Of several things with the same fields, all are filled in,** since they do not exclude each other. Each choice is an entry, and those that are not there can be added with a button. This only happens the first time, so what somebody has removed does not come back.
- **A choice with a `warning`** is shown with it, and is never filled in by itself.
- **It runs in a process of its own** for at most 20 seconds, without a connection to the hub. The Host checks what it returns against the types of the settings, and shows at most 100 choices for each. Secrets can be used by it, but not found by it.
- The Host knows nothing about what is looked for. If `detect` fails, the administrator is told why, and can fill in the settings as usual.

**One page for all apps.** The address of the Host shows the icons of all web apps to the far left, and the chosen app beside them, in a frame. Administration and Settings are at the bottom, and a line below tells how the connection is and what waits for an administrator. On a narrow page, such as on a phone, the icons are at the bottom. A plugin needs nothing special for this. An app that has been opened stays open while others are shown, so nothing is lost. The address has the app and what it shows, such as `#/flow/plugin-flow/hall`, so it can be bookmarked. Each app can also be opened alone, at `/apps/flow/`. After an update, pages that are open load the new version by themselves. Other web sites cannot show the apps in a frame.

**Each app has a side bar of its own,** with what can be chosen in it. It comes from `packages/ui`, so that all look and work the same. It can be made wider, and hidden with Ctrl+B, with its own button, or by choosing the icon of the app that is already shown. The page around tells the app with the event `mixion-side` in its window. All apps have the same width, which the browser remembers. On a narrow page, the side bar slides in over the app. An app from a plugin can use it too, and one that does not works as before.

**Icons come from [Phosphor](https://phosphoricons.com),** with the licence MIT. The Host has all of them, at `/icons/timer.svg` and, filled, at `/icons/timer-fill.svg`, so no page asks the internet. An outline is for what is off, and a filled one for what is on. At `/icons/names.json` it has the names, with the words that each can be found by.

**Each kind of node has a colour:** devices, time, logic, AI, show, shared values and own code. It comes from the category that a type is offered with, and from what it extends, such as `Agent`. What nobody offers to make is a device, and a category that only a plugin has counts as logic. It is the same in all apps. The colour is never alone, since the icon and the name say the same. A type without an icon is shown with one for its kind.

**Settings** are for one browser, and everybody has them: light, dark or as the machine has it, which app to begin with, and its microphone and speaker (14.11).

**Administration** is a part of this page, for those with `admin`: plugins, devices, how tablets and phones reach MiXion (12.6), and a button that restarts all of it, for example after an update. The hub, the Host and all programs then start again, and web apps that have changed are built.

The Host is a convenience. A connector can also be started by hand or on another machine, and is then approved like any other device.

### 14.3 Plugins in their own repositories

The main repository has a `plugins/` folder that Git ignores. Each plugin in it is a repository of its own:

```
bun mixion plugin add https://example.com/my-plugin.git
bun mixion plugin new my-plugin        (copies the template)
```

- `plugin add` downloads a fixed version, installs its dependencies and asks for approval.
- Each plugin has its own lockfile. It finds the SDK in the main repository, because Bun looks for packages in the folders above.
- **Plugins are not Bun workspaces.** This was tested with Bun 1.4.2: a workspace in an ignored folder changes the main lockfile, and installing with `--frozen-lockfile` then fails.
- **The SDK is an optional peer dependency** until it has been published. Otherwise Bun tries to download it and the installation fails. This was also tested.

### 14.4 Energinet

The connector `energinet` shares public data about electricity in Denmark from [Energi Data Service](https://www.energidataservice.dk). It needs no account and has no settings.

| Type | Objects | Outs |
|---|---|---|
| `energinet.PriceArea@1` | `DK1`, west of the Great Belt, and `DK2`, east of it | `price` and `co2` now, and the known `prices` and `co2Forecast` per quarter of an hour |
| `energinet.PowerSystem@1` | `power-system` | power from the sun, from wind on land and at sea, and from power stations, `imported`, and `co2` |

- **The price** is the spot price in DKK per kWh, without tariffs, taxes and VAT. It changes every 15 minutes, by a clock in the connector, and prices for the next day come at about 13.
- **Energinet's rules are followed:** data is asked for as often as it is updated and not more, and the connector waits as long as it is told to if that is too often. Prices are asked for only when those of the next day are missing.
- **It answers for the history** (6.4) of `price`, `co2` and the power system, for at most 7 days. The first question covers the last 26 hours, and what has been read is kept, so a graph of a day asks for nothing. Energinet refuses to tell about the same data twice in a minute.
- **Old data does not look new.** If nothing newer arrives, values are marked stale, and a price that is not known is `null`.

### 14.5 Home Assistant

The connector `homeassistant` makes the devices in [Home Assistant](https://www.home-assistant.io) available as ordinary MiXion objects, and lets flows and apps control them.

**Settings:** the address, such as `http://192.168.1.10:8123`, and a long-lived access token, which is made in Home Assistant under the user's profile. The connector can do what that user can, so a user without administrator rights is enough. Three more settings include locks, alarms and cameras.

**Each entity is one object**, with the entity's id as its key, such as `plugin-homeassistant/light.kitchen`. It has the name from Home Assistant, the area of the entity, or else of its device, as the label `room`, and the name of its device as the label `device`. If one of these is changed in Home Assistant, the object follows at once and keeps its links.

| In Home Assistant | Type |
|---|---|
| lights that can be dimmed | `Lamp`, or `homeassistant.WhiteLamp`, `ColorLamp` or `WhiteAndColorLamp`, which extend it with `colorTemperature` and `color` |
| other lights, switches and input booleans | `Switchable` |
| sensors for temperature | `TemperatureSensor`, always in °C |
| other sensors with numbers | types for what is common, such as `homeassistant.HumiditySensor` and `homeassistant.PowerSensor`, with the unit in the type, and `homeassistant.NumberSensor` for the rest |
| sensors with text or a time | `homeassistant.TextSensor` and `homeassistant.TimeSensor` |
| binary sensors | `homeassistant.MotionSensor`, `homeassistant.ContactSensor` for doors and windows, and `homeassistant.BinarySensor` |
| buttons on the wall, remote controls and door bells, which are `event` entities | `homeassistant.ButtonSensor`, with the events `single`, `double` and `long` |
| other `event` entities | `homeassistant.EventSensor` |
| buttons and button helpers in Home Assistant itself | `homeassistant.Button`, with the event `pressed` and the call `press` |
| covers | `homeassistant.Cover`, or `homeassistant.PositionCover` if the position can be set |
| thermostats | `homeassistant.Thermostat`, which extends `TemperatureSensor` |
| locks and alarms, if chosen | `homeassistant.Lock` and `homeassistant.Alarm`. They only show the state |
| cameras, if chosen | `homeassistant.Camera`, with the out `video` |

- **Left out:** entities that are hidden, or that Home Assistant marks as configuration or diagnostics, and other kinds of entities.
- **Each press is one event,** whatever the maker of the button calls it. The event `happened` has the original name, for everything else that a button can tell. Presses from a time without a connection are not told later.
- **Matter buttons can also tell whether they are held down,** in the outs `down` and `position`. Home Assistant has this in an entity of its own, "Current switch position", which must be enabled there. It is not an object itself.
- **Some remote controls have no entity** in Home Assistant, only triggers for its automations. They are not included.
- **What a sensor measures** is the label `kind`, such as `smoke` or `precipitation`, if it has no type of its own.
- **Nothing changes when the connector starts,** unless a link asks for something else. The ins get the values that the devices have. If something is changed in Home Assistant or on the wall, the in follows, since it would otherwise show a request that no longer holds. This also happens if a device has not done what it was asked to after 10 seconds.
- **Brightness and colour that are set while a lamp is off** are used when MiXion turns it on.
- **A link sends only what is new.** Home Assistant gets a command when the wanted value differs from the actual one, and only the newest if several wait.
- **New and removed entities** are noticed while it runs. An object is removed when its entity has been gone for 10 minutes, so that links survive a restart of Home Assistant. If the id of an entity is changed, that is a new object.
- **Without a connection,** or if a device is unavailable, the values are stale and calls fail. The connector tries again by itself, but not if the token is refused, because Home Assistant can block addresses with many failed attempts.
- **It answers for the history of its entities** (6.4), with what Home Assistant has, which is 10 days if nothing else is set up there. A time when a device could not be reached is a gap. Events have no history.
- **Cameras give single JPEG pictures,** which are asked for one at a time, and only while somebody watches. There are at most 5 each second, and fewer if the camera needs longer. If one fails, the out `problem` tells why, and it is tried again after 1 second, then 2, 4 and so on, up to 30. If Home Assistant refuses the token for a picture, it is not tried again until somebody else begins to watch, since it can block the address. Only the picture is shared, and not its address or the token.
- **A camera needs no new approval,** only the setting. Its type has no standard type above it, since the connector would then need another permission, and the lamps would stop until somebody had given it. Links only need the out `video` to fit.
- `homeassistant.Connection@1` shows whether it works, and why not. It also counts the entities that are left out, by kind.

### 14.6 Seppia

The connector `seppia` runs the model server Seppia on the machine that MiXion runs on, and shares it as `plugin-seppia/server`. While it runs, it fills most of a graphics card, so it can start when it is needed and stop when it is not used.

**`ModelProvider@1`** is the standard type for everything that answers requests to AI models: `models`, the `format` of the requests, `openai` or `anthropic`, the `url`, the `problem` if it does not work, and a `warning` if it works but people should know something. Its call `prepare` is made before a question. It starts the server if that is needed, and returns `isReady`. Since a call may only take 30 seconds and a large model can take longer, it returns after at most 20 with `isReady: false`, and is then called again. It fails if the server cannot or may not start. If `needsToken` is true, requests need the header `authorization: Bearer …` with a token from the call `token` (14.8).

`seppia.Server@2` extends it, and adds the ins `mode` and `stopAfter`, the outs `status`, `outside`, `busy`, `waiting` and `speed`, the event `line` with what the program writes, and the call `restart`.

| `mode` | Meaning |
|---|---|
| `off` | it never runs, also when somebody asks a question, so the graphics card is free. `prepare` fails |
| `auto` | it starts when `prepare` is called, and stops when it has not been used for `stopAfter` minutes |
| `on` | it always runs |

- **`auto` is the mode from the start,** with 30 minutes. With 0 minutes, it starts when it is needed and does not stop by itself.
- **Everything that uses it counts,** also programs outside MiXion that know its address. It never stops by itself in the middle of an answer, but `off` stops it at once.
- **The hub remembers the mode.** With `auto`, it does not run after a restart until somebody asks a question.
- It is not a `Switchable`, since a switch beside the mode could contradict it. A flow sets `mode`.
- **A model that is too large can be extremely slow.** Seppia keeps what does not fit on the graphics card in the ordinary memory, but the card can still become so full that Windows moves things in and out of it all the time. One model of 38 GB gave 1 token per second, where one of 32 GB gave hundreds. The `warning` therefore says so when the last answer had fewer than 5 tokens per second and the card is full. An answer that was stopped counts too.

**Settings:** the model, which is a file or a folder, the program, the longest conversation, the port, other options as on the command line, and folders with models. Only the model is needed. Without the others, Seppia chooses what fits the graphics card.

**It finds the program and the models** (14.2):

- The program is found in PATH, or where Seppia is usually installed.
- Models are `.gguf` files in the usual folders of LM Studio, Hugging Face and llama.cpp, in the folders that have been added to the settings, and in the folder of the chosen model. It never searches a whole disk.
- The name, size and longest conversation are read from the files. A model in several files is shown once, and files that only help a model, such as those for pictures, are left out.
- Seppia can only run some kinds of models. The others are shown with a warning, since a newer Seppia may run them.
- The size is shown without saying whether it fits, since Seppia can keep a part of a model in the ordinary memory. A model of 32 GB works on a graphics card with 24 GB.
- Models in Ollama are not looked for, since their files have no `.gguf` in their names. A folder with Safetensors must be typed.

**Running it:**

- **`status` is `running` when it can answer,** and `starting` while the model is being loaded.
- **If something else has started Seppia on the same port,** that one is used. It is never stopped by MiXion, and `outside` tells why.
- **It never outlives MiXion,** even if MiXion or the connector is killed, since it would keep the graphics card full.
- **If it fails** after it has worked for a minute, it is started again, with longer and longer waits. With `auto`, the next question starts it instead. If it fails before that, something is wrong with the settings, and `problem` has the last line it wrote.
- **Only programs on the same machine can reach it,** and web pages cannot, unless the options say otherwise. It has no key, so every program on the machine can use it.

### 14.7 Conversations with AI models

A conversation is an object. The chat app shows it, but a flow or a program can use it in the same way. Four kinds of objects are involved, each with one owner:

| Type | What it is | Whose object |
|---|---|---|
| `Agent@1` | a definition: `model`, `instructions` and perhaps a `harness`. It does nothing by itself | the server of the chat app |
| `Harness@1` | a program that can run conversations. Its out `sessionType` is the type of its sessions | the plugin for that harness |
| `Session@1` | one conversation with an agent. Any number can use the same agent | the harness that runs it |
| `SessionManager@1` | starts conversations in any harness, lists them, and removes old ones. There is one, `plugin-chat/sessions` | the server of the chat app |

The fifth is the model provider (14.6), which the harness sends its requests to. None of them knows what the others are made of, so the chat app works with every harness and every model server.

- **Each harness has its own type of session,** such as `basic.Session@1`, which extends `Session@1`. The hub gives a request for a new object to the first one who offers the type, so with one type for all, nobody could choose the harness.
- **`model` is a value:** a provider, and the name of one of its models. Without a name, the provider's first model is used.
- **An agent without a `harness`** is run by the first that fits: one that can use tools if the agent may use something, and otherwise the simplest. The harness tells this with its out `usesTools`.

**The harness `basic`** sends the conversation to the model and shows the answer, without tools. **Pi** can use tools (14.9). `packages/agent` does what is the same for all harnesses: the queue, the messages, making the model ready, the tools for MiXion's objects, asking people, and what happens after a restart.

**A session**

| Outs | Meaning |
|---|---|
| `state` | `idle`, `loading` (the model server is starting), `working`, `waiting` (for a person) or `failed` |
| `answer` | the latest complete answer, easy to link to a display |
| `messages` | the latest 200 messages, with what the model thought. One with the role `tool` is something that was done |
| `uses` | for those: what the tool was given, what it returned, and whether it worked. Long texts are cut |
| `requests` | what it asks a person |
| `queued` | questions that wait for their turn. `queuedPictures` has the pictures of each |
| `definition` | what it got from its agent |
| `outdated` | its agent has been changed since |
| `usage`, `lastUsed`, `problem` | tokens in this conversation, when it was last used, and why it failed |
| `speed` | tokens per second in the latest complete answer, measured by the harness, so it works with any model server |

| Calls | Meaning |
|---|---|
| `send` | a question, perhaps with pictures. It returns at once, and waits for its turn if an answer is being written |
| `picture` | a picture that was sent with a message, by its name |
| `reply` | answers a request |
| `stop` | stops the answer, and forgets the questions that wait |
| `retry` | asks the latest question again |
| `update` | goes on with the agent as it is now |
| `rename` | gives it another title. The first is made from the first question |

The event `piece` is a part of an answer and where in the text it belongs, and `answered` is the whole of it. The out `writing` is a stream of the text alone, without what the model thought, for something that reads it aloud. It starts anew after each tool, and ends when that text is complete.

- **It keeps the definition that it started with,** also when the agent is changed or removed, until somebody calls `update`. A node in a flow does this by itself.
- **An answer that is being written is also saved in `messages`,** about once a second. Somebody who comes in the middle gets what is there, and adds the pieces that follow.
- **It is saved by the hub,** so it can be read while the harness is not running, and goes on after a restart. An answer that was interrupted is marked as not complete, and can be asked for again.
- **Everybody with `read` can see a conversation.**
- **The chat app shows the `warning` of the model server,** since people notice there that something is slow.
- **An answer is never shown as HTML.** A model can be fooled into writing anything, so the chat app shows no HTML or pictures from it.

**Pictures** can be sent with a question, if the provider says that the model can see. They are chosen, pasted or dropped in the chat app.

- **At most 4 at a time.** The browser makes them smaller, since a call can have 1 MB in all. They are sent as JPEG, so what was transparent is white.
- **They are files,** in the data folder of the harness, and a message only has their names. They are removed together with the last message that has them. What a file is is decided by its first bytes, and only JPEG, PNG, WebP and GIF are taken.
- **A model that cannot see** never gets them. If the agent was given such a model after the question was asked, the conversation says so instead of answering as if there were none.
- **Basic sends the latest 8** of a conversation again with each question, and tells the model about the others. Pi has its own copy of the conversation.
- Somebody who may only read a conversation cannot see its pictures, since that is a call.

**How much a model thinks** can be chosen for models whose provider tells which levels they have: `off`, `on`, `minimal`, `low`, `medium`, `high`, `xhigh` and `max`.

- **The agent has a level** in its in `thinking`, which is a part of the definition. The in with the same name on a conversation counts before it, from the next question. Without any, nothing is sent about it, and the model does as it usually does.
- **A level that the model does not have is not used,** such as after another model was chosen.
- It is sent as `reasoning_effort`, where `off` is `none`. For a model that can only think or not, `on` is sent as `medium`, which such servers take as a yes.

**What an agent may do**

An agent acts for whoever asks it (12.3). It may do what that person may do, within the rules of the agent and the limits of the harness.

- **Each question has its own asker,** also when several people write in the same conversation. If a question waited while the harness was restarted, nobody is behind it any more. An agent that uses things in MiXion then says that it must be asked again.
- **In a flow nobody asks.** The agent acts for the one who deployed the flow, through the flow's mandate (12.3). Its own rules still count.
- **An administrator can decide otherwise for an agent,** in Administration. It then has permissions of its own, whoever asks it (12.3).
- **It asks before it edits,** whatever its rules say. The person can answer "always in this conversation", but not for a deploy.

Some ins of the agent also decide what it may do, and also where it works with files and which skills it has. They are not a part of the definition that a conversation keeps: a change counts in all of its conversations from the next question, so that something can be taken away. Without its agent, a conversation may do nothing.

| In | Meaning |
|---|---|
| `tools` | rules for MiXion's objects. Without any, it may do nothing with them |
| `ownTools` | the harness's own tools, for files and commands: `off`, or `ask`, which it is from the start |
| `folder` | where it works with files. Without one, each agent has a folder of its own in MiXion's data folder |
| `skills` | the skills that have been chosen for it, see below |
| `flows` | whether it can see flows and make drafts of them: `off`, `read` or `draft` (11.10) |

**MiXion's objects.** An agent gets four tools: `mixion_find`, `mixion_read`, `mixion_set` (an in) and `mixion_call`. Those for flows (11.10) and dashboards (14.16) are extra. One tool for each call of each device would be hundreds in a house with Home Assistant. `mixion_find` looks for words in the name, id, type and labels, and for the whole name of an in or an out, so "kitchen temperature" finds "Kitchen air" if that has a `temperature`. Rules say which objects they work on:

```json
{
  "all":     { "access": "use" },
  "heating": { "select": { "type": "homeassistant.Thermostat@1" }, "access": "ask" },
  "locks":   { "select": { "type": "DoorLock" }, "access": "none" },
  "office":  { "select": { "type": "Lamp", "labels": { "room": "office" } }, "access": "read" }
}
```

- `access` is `none`, `read`, `ask` (read, and ask a person before each change) or `use`. A `select` can have `object`, `type` and `labels`, and all that are given must fit.
- **The rule that says most about an object counts:** first one for the object itself, then one with a type, then the one with most labels. If two say as much, the strictest counts.
- **The chat app shows one choice for everything,** which for a new agent is `use`. An agent made in another way may do nothing from the start. Other rules are written in the Explorer for now.
- **The rules are checked by MiXion, not by the model.** A name or a text from a device could contain instructions that fool a model, but it still cannot do more than the rules allow.
- **Never allowed:** objects whose types have the tag `ai` or `system`, such as agents, conversations, model servers, flows, the Host and the hub, and nodes in flows. An agent could otherwise answer its own requests, change agents and their rules, or approve devices, plugins and permissions. This counts whoever asks, since a text from a device can fool a model without the person noticing. There are two exceptions: a flow that has been made a tool, which can only be used as that, and the tools that make flows (11.10).
- **Models send values of the wrong type,** such as `"True"`. What is clear is converted, and the rest is refused with an explanation that the model can use.
- **An answer never begins without the tools that the agent should have.** A model that lacks a tool may pretend that it used it. The chat app therefore also shows what was done, and not only what the model says about it.

**Files and commands** give an agent everything that MiXion's user account on the machine can do, including reading MiXion's keys. The folder is where it starts, and not a fence.

- **It asks each time.** A person can answer yes, no, or "always in this conversation", which counts for that kind of thing until the program restarts.
- **Only those with the permission `system` can say yes.** Others can use the agent, but a command waits for somebody who may allow it.
- **An agent can be trusted** with the call `trust`, which also needs `system`. It then does not ask, and can only be used by those with `system`. This is an out, `isTrusted`, and not a setting, so that it does not come along when a flow is copied. If the agent is changed, the trust ends.

**Asking people.** A request in `requests` has a title, a text, and the possible answers, or none if any text will do. While it waits, the state is `waiting`, for as long as it takes. The chat app shows it in the conversation and in the list. The manager has the event `needsPerson`, such as for a message to a phone, also for agents outside MiXion (14.10). In a flow nobody may be there, so an agent for flows should use rules without `ask`.

**Instructions and skills that agents share**

An agent is complete in itself, with its instructions typed on it. What several agents use is a file, and an object shows it:

| Type | File | What it is for |
|---|---|---|
| `Instructions@1` | `instructions/<name>.md` | its out `text` is linked to the in `instructions` of any number of agents |
| `Skill@1` | `skills/<name>/SKILL.md` | something an agent reads only when it needs it. It begins with a `description` that says when, and its folder can have other files, also programs. The format is the same as in Pi, Claude Code and GitHub Copilot |

- **The file is what counts.** It can be changed in MiXion or in any editor, and the object follows within a second. There is no other copy that could differ.
- **The server of the chat app has them** in its data folder, `plugins/chat`. Other folders with `instructions/` or `skills/` in them can be added in its settings, such as the `.claude` folder of a repository. They can only be read, unless the setting says that they may be changed too.
- **A harness can show skills of its own.** Those that Pi writes for itself are objects too, so that other agents can use them (14.9).
- **The call `save`** can be given the `version` that was read. It then fails if somebody has changed the file since.
- **Nothing is deleted.** The call `remove` moves the file to the folder `trash` in the data folder of its owner. Agents that were linked to instructions keep the latest text as their own.
- **Changing a skill needs the permission `code`,** since it can have programs, and an agent does what it says.
- **New ones** are made with `plugin-chat/files`, of the type `AgentFiles@1`, or by making the file.
- **A skill is used from the next question,** like what the agent may do. If one that was chosen is not there any more, this is shown among the messages, and the agent answers without it.
- **A skill can be read without asking,** also by an agent that may not use files. To run a program in it is a command like any other.
- The harness must run on the same machine as the files of the skill.

**In a flow**

- **A conversation is a node,** such as "Conversation with Basic", and keeps one conversation. Its agent is a node too, whose out `agent` is linked to the conversation, or one from the chat app, chosen as a setting.
- **A question** comes from an event with a `text`, such as from Text or Text box (11.4, 11.7). The out `answer`, or the event `answered`, goes on to the rest of the flow.
- **It may begin without an agent,** since the link gives it one a moment later. It then takes the definition.
- **It follows its agent.** Nobody is there to call `update`, so a change of the agent is used from the next question. The conversation goes on with what was said before.
- **"Ask an agent" has a new conversation for each question,** where the agent knows nothing from before. Its call `ask` takes a text, its out `answer` has the latest answer, and its event `answered` has the `question`, the answer as `text`, and the `session`. Questions wait for each other, at most 200, and the out `queued` shows them. They also go on after a restart. If one fails, the out `problem` says why, its conversation is kept, and the next one begins. While no harness is running, they wait. Each node has a queue of its own, and all conversations from one node are one group in the chat app. They are cleaned up like other old ones. Both the node and the manager belong to the server of the chat app.
- **"Tool for agents" makes the flow something that agents can do,** see below.
- **The chat app shows a conversation that is a node** with the others, marked "in a flow", and people can take part in it. The agents of flows are not listed there, since they are changed in the flow.
- **It is not cleaned up,** since it belongs to its node.

**A flow as a tool**

The operator `ai.Tool` has a `name` and a `description`, which the model reads. An agent that is asked about the weather can thus use the tool `flow_weather`, next to the four for MiXion's objects.

- **When an agent uses it,** the event `used` has the text that the agent wrote. The flow sends its result to the call `answer`, and the agent goes on with that text.
- **One at a time.** An answer does not tell which use it belongs to, so the others wait. Without an answer within `seconds`, which is 60 from the start, the agent is told that the flow did not answer. An answer that comes later than that could be taken for the next one, so `seconds` should be long enough.
- **The rules of the agent decide,** as for any object, with the type `Tool`. It needs `use`, or `ask`. To `read` is not enough, since a flow can do anything, also what the agent itself may not.
- **The tools are there while the flow runs,** also for programs outside MiXion (14.10).
- **Other plugins can offer tools too.** Any object that extends `Tool@1` is one. Its call `use` returns at once with an id, and the event `finished` with the same id has the `text` or the `problem`.

**The session manager**

- **`start`** takes an agent and a first question, perhaps with pictures, a level of thinking and whether to read aloud, and returns the session. If the question cannot be sent, no conversation is left behind. `sessions` has the title, agent, model, harness, state and last use of each.
- **What started a session is remembered:** a person, or a node in a flow. Nobody has to mark the recurring ones. All from the same node are one group, which the chat app shows as one line, such as "Should the heating be on? (212)".
- **Old sessions are removed** when they have not been used for `keepDays`, which is 30 from the start. 0 means never.
- **Never removed by itself:** a session with its in `keep` on, and one that is working or waiting for a person.

`rules` gives some of them another time, in the same way as in the Recorder:

```json
{
  "recurring": { "select": { "startedBy": "flow" }, "keepDays": 2 },
  "heating":   { "select": { "node": "plugin-flow/heating/ask" }, "keepDays": 14, "keepLast": 10 },
  "trials":    { "select": { "agent": "plugin-chat/test", "model": "qwen" }, "keepDays": 7 }
}
```

- A `select` can have `startedBy` (`person` or `flow`), `node`, `agent`, `model` (a model or a provider) and `harness`, and all that are given must fit.
- `keepLast` keeps that many of the newest in each group, even if they are older.
- If several rules fit, the longest time is used, so the questions about heating are kept for 14 days and not 2. `keepDays` of the manager is used only if no rule fits.
- **`remove`** uses the same `select` to clean up by hand. With `isTrial`, it only counts them.

### 14.8 Model servers

The connector `models` uses model servers that run already: LM Studio, Ollama, OpenRouter, and others with the same format as OpenAI. Each server in its settings has a name, an address, perhaps a key, and perhaps the only models that should be shown. It is shared as a `ModelProvider`, such as `plugin-models/openrouter`.

- **LM Studio and Ollama are found** while they run, at their usual ports. OpenRouter can be added with a button, and needs a key.
- **The models come from the server's own list.** LM Studio, Ollama and OpenRouter also tell which models can see pictures, and which cannot answer questions. Those are left out. They also tell how much a model can be told to think: OpenRouter and the newer LM Studio and Ollama with the exact levels, and an older Ollama only that it can. A server that tells nothing has models without pictures and levels in MiXion, also if they could use them. Ollama does not tell how long a conversation can be, so `context` is 0. The same is true of LM Studio until a model is loaded, since it can load one with much less than the model's own limit.
- **The list is read every 15 seconds** from a server on the same machine, and every 10 minutes from others. A server that does not answer has a `problem` and no models until it is there again.
- **It does not start or stop a server.** LM Studio and Ollama load a model when a question needs it, and have their own settings for when it is removed. Two large models seldom fit on one graphics card, also when one of them is in Seppia. MiXion does not keep them apart yet.

**Keys stay in the connector.** A harness is often a program made by others, so it does not get the key:

- The `url` of a server with a key is a small gateway in the connector, which puts the key into each request. It can only be reached from the same machine, and only passes on what is needed to use models, and not, for example, what shows an account.
- It needs a token from the call `token`, which works until it has not been used for an hour. Whoever may control the `ModelProvider` can get one.
- The key is only sent to the address in the settings, also if the server points to another one. There is a `warning` if it is sent to another machine without encryption.

### 14.9 Pi

The connector `pi` runs conversations with [Pi](https://pi.dev), a harness made by others. It is approved like any other plugin, and asks for `read` and `control` of everything, since the rules of each agent decide the rest. Pi runs in the connector's own process.

- **It has its own fixed version of Pi.** An update of Pi cannot change what the house does. A new version comes with a new version of MiXion, when it has been tested.
- **The agent's instructions replace Pi's own,** which are for writing programs. Pi is also told about the home, its folder and its configuration.
- **It asks** before it changes files, runs commands, or uses what an extension or an MCP server has added. It may read in its own folder, in its skills, in Pi's manual and in its configuration without asking, but not the files that can have keys.
- **Pi saves its own conversation,** so it goes on after a restart with all that it knew, and makes a long one shorter before the model's limit. It is removed together with the conversation in MiXion.
- **What it runs does not get MiXion's key.** The environment of commands does not have it. A command that somebody says yes to can still find it in the data folder.

**It is configured like any other Pi.** The connector has a folder with Pi's normal files, `plugins/pi/config` in the data folder: `settings.json`, `mcp.json`, `AGENTS.md`, `SYSTEM.md`, `extensions/`, `skills/`, `prompts/`. They count for all agents that use Pi. A setting can choose another folder, such as that of a Pi that somebody uses in a terminal. Without that, nothing from outside MiXion is used, so agents behave in the same way on every machine. The model always comes from the agent.

**It can extend itself.** When somebody asks for it, Pi reads its own manual and writes an extension, a skill or a setting, after somebody has said yes to each file. `pi install` in a command installs a package for this Pi.

- **The skills in its configuration are objects too,** such as `plugin-pi/skill-weather`. All of Pi's agents that may use files have them already, and others can be given them. They can be changed in MiXion, but only if the configuration is MiXion's own.
- **A change is used from the next question,** in all conversations. The files are looked at before each question, so this is also true when a person edits them.
- **A mistake is shown among the messages** and does not stop the conversation, so that Pi can repair it. The tool `pi_check_config` finds mistakes before they are used.
- **An extension runs in the connector, with everything that the machine's user may do.** To say yes to one is to trust it completely, in the same way as a plugin.
- **Questions from extensions** are shown in the chat as requests. What only makes sense in a terminal, such as colours and keys, is left out.
- **A folder that an agent works in can have files for Pi** in `.pi`. These are not used, since opening a folder is not the same as trusting the programs in it. `AGENTS.md` is read.

### 14.10 Agents outside MiXion

The connector `mcp` lets programs with an agent of their own, such as Claude Code or a Pi in a terminal, use the objects in MiXion. They connect with [MCP](https://modelcontextprotocol.io), and get the same four tools as our own agents, from the same code: find, read, set and call. The connector is approved like any other plugin, and asks for `read` and `control` of everything, since the rules of each program decide the rest.

**Each program is an object** of the type `OutsideAgent@1`. It is made in the chat app, under "Outside agents".

- **Its in `tools` has rules like those of an agent** (14.7). A new one may only read. A change is used from the next thing that the program does, without connecting again.
- **It can never use** agents, conversations, flows, the administration, or itself, like our own agents.
- **It has a token,** which the call `newToken` makes. It is shown once, with the text to paste into the program. Only a hash of it is saved. A new token replaces the one before and ends what was begun with it, and a removed object's token stops working.
- **It asks people** through its `requests`, where the rules say `ask`. The chat app shows them, and the manager tells about them with `needsPerson`. "Always" counts until MiXion restarts. Most programs give up after a minute without an answer, so they are told every 15 seconds that a person has not answered yet. If a program still gives up, nobody is asked any more, and nothing is done.
- **What it has done is in `uses`,** the latest 100, with the time and the result. Nobody has to trust what the program says about it. What was only read is forgotten before what was changed.

**Only programs on the same machine can connect,** at `http://127.0.0.1:7440/mcp`. A setting changes the port. The connector looks at the host and the origin of each request, so that a web page cannot use it, also if its name leads to this machine. From other machines it needs the certificates in 12.6.

**The connector remembers nothing between two requests,** except the tokens and what is shown on the objects. So a program goes on after a restart of MiXion, and both the older versions of MCP and the one from 2026-07-28 can be used.

Flows that are tools are listed too, while they run. All tools are always listed, also to a program that may only read, since many programs ask for the list only once. The answer then says what it may not do, and where a person can allow it.

**Later:** asking the program's own user, which MCP calls elicitation, instructions and skills as its prompts and resources, and login through the browser. Files and commands are not offered, since the programs have their own.

### 14.11 Sound and voice

The app Audio has the voices, and what turns speech into text and text into speech. It is one of our own apps, and its program offers the nodes. The microphone and the speaker of a browser belong to the page around the apps (14.2).

**A browser is an object,** once somebody has turned that on in Settings, in that browser. While MiXion is open in it, on any page, it is an `AudioStation@1`, with the out `audio` from its microphone and the in `audio` for its speaker. A flow uses it like any other device.

- **It is turned on once for each browser,** and has a name, such as "Tablet in the kitchen", and a volume. The browser remembers all three. It also asks for the microphone then, so that it does not have to later.
- **If MiXion is open in two tabs,** the first one has the station. The other one takes over when the first is closed.
- **An app that is opened alone,** at an address such as `/apps/audio/`, has no station, since the page around it is not there.
- **Browsers are silent until somebody has pressed something** on the page, also after it has been loaded again. The page says so if a sound comes before that.

**How it works:**

- **Push to talk:** sound is sent only while somebody holds the button. The first piece has `start` and the last has `end`, so nobody has to guess when a sentence is over.
- **The microphone is on only when it is used.** It is turned on by the first press, and off 30 seconds after the last one, or at once when nobody receives the sound. Browsers allow it only on `localhost` or with a certificate (12.6).
- **Pressing the button interrupts.** The speaker is silent at once, and the event `began` of "Speech to text" can be linked to `stop` of "Text to speech", and to `stop` of the conversation. Then the agent also stops its answer, and forgets the questions that wait, so that it is ready for what is said now (14.7). Without the second link, it writes the rest of its answer first.

**Two nodes** do the work, in flows, in Chat and for the button on every page:

- **Speech to text:** takes sound, and has the event `heard` with the text, which fits `send` of a conversation.
- **Text to speech:** takes a stream of text, such as `writing` of a conversation, or the call `say`. It begins with the first sentence while the rest is being written. Code is left out, and signs for headings and bold text are not read. Sound is sent at most 400 ms before it is heard, so `stop` works with any speaker.

**What is said in one go** is the choice `divide` of "Text to speech". Models begin anew each time, so a sound that a model puts before its first word comes as often as that. `divide` of the object `Voices@1` is the usual choice, and is made in Audio, under "Voices".

| Choice | What happens |
|---|---|
| `sentences` | Each sentence by itself, and the first may end at a comma. Speech begins early, and follows a text that is being written. It is used if nothing is chosen. |
| `first` | The first one by itself, and then the rest together. If more is still being written when only 1.5 seconds are left to hear, what is complete is said, so that nobody waits. |
| `all` | Everything together. Nothing is heard until all of it has been written. |

At most about 400 letters are said in one go, since OmniVoice divides a longer text by itself. The older Pocket (14.12) always divides a text into sentences.

`examples/flows/talk-with-an-agent.json` is a flow with both, and can be imported in Flows. A model must then be chosen on its agent.

**In Chat,** a button beside the field for messages does the same without a flow. The page makes the same two nodes for itself, which are removed when it is closed. What is said is sent as a message, and the answer is read aloud. Pressing the button also stops the answer in the conversation that is shown. "Be silent" only stops the voice, and the rest can be read.

**On every page,** a button with a microphone is among the icons of the apps, once the microphone has been turned on. Somebody holds it and speaks, and the answer is read aloud and shown beside it. Settings tells what it talks with:

- **An agent,** which is the first one unless another has been chosen. The same conversation goes on if the last question or answer was less than 10 minutes ago, and otherwise a new one begins. "New conversation" beside the answer begins one at once. A short press on the microphone shows the answer again, so this can be done before anything is said. All of them are in Chat too, with a link to the one that is shown. When it is opened there, or somebody goes on with it there, the button does not show the answers any more. If the agent asks for something, such as permission to turn on a lamp, the answers are buttons there. A function or a script can only be answered in Chat, where the code can be read.
- **The flows that listen to this browser.** The sound then goes to whatever the station is linked to, and the page starts no conversation. Only one of the two hears what is said, so that nobody answers twice.

A dashboard can have such a button too, with an agent of its own (14.16). Chat, that tile and the button on every page each make their own two nodes, which are removed when the page is closed.

**Only one of them reads aloud at a time,** in all pages of one browser. The one that was used last reads, and the others are silent and stop following their conversation until they are used again. When a conversation is opened in Chat while its answer is being read, the voice goes on, and "Be silent" in Chat stops it too. This does not concern flows, which use the station.

**Which answers are read aloud** is decided by the in `readAloud` of the agent: those to what somebody has said, which it is from the start, all of them, or none. The button with a speaker beside "Hold to talk" turns all of them on or off for one conversation, which remembers it. An answer is only read aloud in the browser that asked, so that a tablet on a wall does not begin to speak because somebody types on a phone. Each answer also has a small button that reads it aloud.

**Models are objects,** of the types `SpeechToTextModel@1` and `TextToSpeechModel@1`. Any plugin can share one, and both nodes use what is there. A `SoundCleaner@1` is a model too, which removes noise. The call `clean` of `Voices@1` uses the best one, for a page that makes a voice.

- **The one with the highest `priority` that is ready is used.** If a better one is not ready, it is started for the next time, so nobody waits for it. If one fails, the next one says the same sentence. A node can also be told to use a certain model, and then waits for it.
- **`mode`** is `off`, `auto` or `on`, as for Seppia (14.6). With `auto`, a model stops when it has not been used for `stopAfter` minutes.
- **`priority` and `mode` are ins,** so a flow can change them, such as turning off a model on the graphics card while a game runs. People set them in Audio, under "Models".
- **`install`** gets what the model needs from the internet. This can be several GB, so a person starts it, and `needs` tells first what it gets and from where. It needs the permission `system`.

**Voices are objects too.** A `Voice@1` is a sample of 3 to 12 seconds, the text that is said in it, which may be empty, and settings for each model. The same voice therefore works with all models, also with one that is added later. They are made in Audio, from the microphone or a file, and the text is written by "Speech to text".

- **They belong to the app and not to a node,** since Chat and several flows use the same ones. Each node can choose a voice, and `voice` of the object `Voices@1` is the usual one.
- **Each model tells what can be set for it,** in its out `settings`. The app shows fields for that, and knows no model.
- **A model can keep what it has learned from a sample,** so that it begins to speak earlier. It does so when a voice is made or changed, and when it starts.
- **A sample must have whole sentences.** If it stops in the middle of one, its last word can come into everything that is said. The app warns about it.
- **The text may be empty.** Only OmniVoice uses it, and it then works from the sound alone, such as for a sample in a language that Parakeet cannot write. Without a text, OmniVoice would load Whisper to write it, so it is given an empty one instead. How well this works has not been measured.
- **A sample is cleaned when a voice is made:** noise is removed, and the level of speech is evened out to -20 dBFS, with at most -1 dBFS for the loudest part. Pauses are not counted, and it is raised at most 20 times.
- **Noise is removed by DPDFNet if it is installed** (14.12), and otherwise by RNNoise, which is in the page. With RNNoise, a soft sound between two sentences could remain, and OmniVoice then put it before nearly everything that it said. DPDFNet removed it. Both can be chosen when a voice is made, so that they can be compared. The page sends 5 seconds at a time, with the second before them, since a call has at most 1 MB. It takes about 0.7 times as long as the recording, and one of more than 60 seconds is always cleaned by RNNoise.
- **Two sliders** tell how much of the result is used, and how much quieter it becomes where nobody speaks, such as between words. RNNoise tells for each 10 ms how likely it is that somebody speaks, also when DPDFNet removes the noise. Only 30 ms beside speech is kept as it is, so that gaps between words are reached too. A sound there would come into everything that the voice says. The result can be heard first. Speech that a model makes is not changed, since that would have to wait for all of it.
- **They are files,** in `plugins/audio/voices` in the data folder. A voice that is removed goes to a trash folder beside it.

**Between the nodes and a model,** requests go directly by HTTP, only on the same machine, and with a token from the call `token`:

| Request | Content |
|---|---|
| `POST /hear` | a WAV file; the answer is `{ text }` |
| `POST /clean` | a WAV file; the answer is a WAV file with one channel, without the noise |
| `POST /speak` | `{ text, voice: { id, text, settings } }`; the answer is samples of 16 bits while they are made, with the rate in the header `x-sample-rate` |
| `PUT /samples/<id>` | the sample of a voice as a WAV file, after `/speak` has answered 409 because it does not have it |
| `POST /learn` | the voice, so that it is ready before it is used |

`packages/speech` has all of this, also how files are fetched and checked, and for models in Python: the model runs in a process of its own, which gets its work through standard input. When it crashes or is stopped, the plugin goes on.

**Nothing that is said is kept.** The sound is forgotten when the text has been written. The text is kept only where it is sent, such as in a conversation.

**Measured** on one machine, with a short question, a model that answers at once, and OmniVoice: the first sound came 1.3 seconds after the button was released. Writing the text took 0.25 seconds, and the first sentence about 0.65. With a model on the processor, it was 0.8 seconds with Pocket 100M (14.14), and 1.8 with the older Pocket (14.12).

**Not yet:** other languages than English, microphones and speakers without a browser, a word that wakes it, and knowing who speaks.

### 14.12 Speech on the processor

The connector `sherpa` has three models that need no graphics card. All of them run with [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) in Bun.

- **Parakeet** (`parakeet-tdt-0.6b-v2`) turns English speech into text. A question of a few seconds takes 0.1 to 0.3 seconds. It was chosen after comparing four models with the same ten clips: one other was as fast with more mistakes, and one had fewer mistakes but was ten times slower.
- **Pocket** turns text into speech with any voice, about 2.5 times faster than it is heard. The first sound comes after 0.6 to 1.3 seconds, since this version of it gives a sentence only when it is complete. Its samples begin with 350 ms of silence, which the connector adds. With 90 ms, it often lost the first word: it was right in 9 of 25 sentences, and in 24 of 25 with 350 ms.
- **DPDFNet** (`dpdfnet8_48khz_hr`) removes noise from samples of voices (14.11).

They are about 660, 200 and 15 MB. The first two may be used freely if the makers are named (CC-BY-4.0), and DPDFNet has the licence Apache-2.0. The addresses and checksums of the files are fixed in the connector. They can be in a folder of their own, which is a setting.

### 14.13 OmniVoice

The connector `omnivoice` turns text into speech on an Nvidia graphics card, with [OmniVoice](https://github.com/k2-fsa/OmniVoice). It sounds better than Pocket. **The model may not be used commercially.**

- **It runs in Python.** The connector can install its own, with fixed versions, which is about 9 GB. A setting can choose a Python that has it already.
- **It starts by itself only if the card has room:** 6 GB free, and at most 60% busy. Otherwise Pocket speaks, and `problem` tells why. With the mode `on` it always starts. It uses about 5 GB, and is ready after 12 seconds.
- **The time depends on the steps,** and hardly on how long the sentence is: 0.4 seconds with 8 steps and 0.7 with 16, on an RTX 4090. Each voice has its own number of steps, and 12 is used if nothing is chosen.
- **What it has learned from each voice is kept** beside the sample, so a voice is ready after a few milliseconds.

### 14.14 Pocket by Kyutai

The connector `kyutai` turns text into speech with [Kyutai's own program](https://github.com/kyutai-labs/pocket-tts) for Pocket, on the processor. It begins to speak much sooner than Pocket in 14.12, since it gives sound while it makes it, and its models are newer.

| Model | Priority | Size | First sound | Faster than it is heard |
|---|---|---|---|---|
| Pocket 100M | 50 | 219 MB | 0.1 seconds | 3 to 4 times |
| Pocket 18M | 45 | 112 MB | 0.04 seconds | 12 to 15 times |

- **They are two objects,** so somebody can compare them in Audio, turn one off, and install only one.
- **To copy a voice, Kyutai asks for an account** at Hugging Face that has accepted [the terms](https://huggingface.co/kyutai/pocket-tts). A token from it is a secret setting of the plugin. Then the models are installed again in Audio, if they were installed without it.
- **Without a token,** it only has the voice Alba. It then refuses to speak with one of our voices, instead of using another one, so the next model does it.
- **The connector gets all files itself,** and the program never sees the token or the internet. The token is only sent to `huggingface.co`. The files have fixed versions and are checked. Hugging Face does not tell the checksum of the files with terms, but the id that Git has for them depends on it, and that is checked instead.
- **A voice is worked out once,** when it is made or changed, which takes 1 to 2 seconds. The result is a file of about 5 MB beside the sample.
- **The program has an address of its own** on the same machine, at a port that the system chooses, and without a token. Only the connector uses it, but others on the machine could let it speak too. It stops with the connector.
- The program has the licence MIT, and the models CC-BY-4.0. A voice may only be copied if its owner has said yes.

### 14.15 Cameras

The connector `cameras` gets video and sound straight from cameras on the network, with RTSP. The doorbell from Reolink was the first. Cameras can also be in Home Assistant (14.5), which gives single pictures but needs no password for each camera.

**Settings:** a list of cameras, as with model servers. Each has a name, an address such as `rtsp://192.168.1.20/h264Preview_01_sub`, a user and a password. Each camera is shared as `cameras.Camera@1`, with the outs `video`, `audio` and `problem`.

- **Only while somebody watches or listens,** it is connected to the camera. Pictures and sound come over the same TCP connection, which also passes through Wi-Fi without lost packets.
- **H.264 only,** passed on as the camera sends it, so the hub and the connector do little work. A camera that sends H.265 has a `problem` that tells to choose H.264 in its settings, or another stream. The small stream of a camera comes first. The large one is another address, and becomes a choice of quality when routes and formats can be asked for (10).
- **Sound becomes samples of 16 bits,** so that flows and speech models can use it. AAC is decoded with FAAD2, which has the licence GPL-2.0, and G.711 is also understood. Talking through a doorbell comes later.
- **The password is only sent to the camera,** with Digest if the camera asks for it, else Basic. Only the pictures and the sound are shared. If the camera refuses the password, it is not tried again until somebody else begins to watch, since cameras can lock the user after a few failed attempts. Other problems are tried again after 1 second, then 2, 4 and so on, up to 30.
- **Pieces that miss a part are left out,** and the video goes on at the next picture that does not need the ones before.
- **Reolink:** RTSP must be turned on in its app, under the settings for the network. The small stream is `h264Preview_01_sub`, about 640 × 480, and the large one `h264Preview_01_main`.
- The time of a piece is when it came, so sound and pictures can be a little apart.

### 14.16 Dashboards

A dashboard is a page in MiXion with tiles that show and set things. It is not made for one tablet: the same one works on a wall, on a computer and on a phone. The app Dashboards shows them, and has the editor.

**Each dashboard is an object** with the standard type `Dashboard@1`, which the hub saves. Its in `content` has the tiles and how they are placed, so everybody who has it open sees a change at once. Who may see and change it is decided by permissions, as for any other object: `content` needs `edit`, and what the tiles do needs `control` of the objects behind them. The app hides its button Edit from those who may not.

| Part of `content` | What it has |
|---|---|
| `look` | `grid` or `free` |
| `tiles` | by id: the kind of tile, its name and icon if they are not those of the object, the object that it shows, and its settings |
| `grid` | by id: column, row, width and height, in cells |
| `free` | by id: x, y, width and height, in pixels |

- **Both layouts are kept,** so changing between them loses nothing.
- **A tile uses objects directly,** with the permissions of the one who looks at the page. A dashboard never gives anybody more than they have. A tile with something that they may not see says so.

| Kind of tile | What it shows |
|---|---|
| `object` | an object: its controls (11.7), or its value. A lamp has a switch and a slider |
| `value` | one out, large, such as a temperature, or the picture of a camera |
| `scenes` | a button for each scene, with brightness and colour temperature (14.17) |
| `talk` | a button to talk with the agent that was chosen, and its latest answer (14.11) |
| `area` | what a plugin has made for its type (11.8) |
| `graph` | lines for any number of outs, without a flow. They begin with what is known of earlier, as in the node Graph |
| `button`, `text` | what a flow decides, see below |

**On a narrow page,** the grid has fewer columns, and tiles keep their order from top to bottom. The last one in a row takes the room that is left. A free layout becomes a grid there, in the same order.

**A free layout begins as the grid looks** on the page where it is first chosen. On a page that is not as wide as where it was made, all of it is drawn smaller, so that nothing is outside.

**While a tile is dragged,** the page shows where it will land, and the others make room at once. It is only saved when it is put down. Everything can also be done with the keyboard: an arrow moves the tile, with Shift it changes the size, and Delete removes it. On a narrow page, tiles can be added and removed, but not moved.

**What a tile shows** is chosen from the type when the object is added: a switch for an in that is on or off, a slider or a list for one with a range or with choices, a button for something that happens once, and otherwise its value. A value that was just set is shown for 3 seconds. If the object has not answered by then, the tile shows how it really is.

**A camera is only asked for pictures while somebody can see its tile,** and not while the page is behind another one.

**What a flow decides.** A tile of the kind `button` or `text` is a port of the dashboard: a button is an event, and a text is an in that takes any value. The dashboard can then be put into a flow as a node, like any other object.

- **Each dashboard has a type of its own,** such as `dashboard.Office@1`, which extends `Dashboard@1`. Its name comes from the name that the dashboard had first, and does not change with it.
- **The server of the app makes the type** from the tiles, each time they change (7.4). A button that is added is a compatible addition. If one is removed or gets another label, the type gets a new version, and a link to what was removed shows a problem in the flow.
- **The tile has the name of its port** in `port`, such as `events.goodNight` or `ins.message`. It stays when the tile gets another name, so that no link is lost.
- **To press a button** is the call `press` with the name of the button, which anybody who may use the dashboard can make, also an agent.

**Dashboards that an agent makes.** Somebody writes "Help me make a dashboard for the kitchen" in Chat, and the agent makes it, or changes one that is there. An agent that may change things in MiXion (14.7) has two tools for this, if the one who asks may change dashboards:

| Tool | What it does |
|---|---|
| `dashboard_read` | lists the dashboards, or reads the tiles of one |
| `dashboard_change` | makes a dashboard, or adds, changes and removes tiles |

- **The agent says what, and our code decides how.** It gives the id of an object, and gets the tile that fits its type, in the first place with room. It can also choose one value, a graph, a button or a text for flows, and a place and a size in the grid.
- **A person is asked each time,** and sees which tiles are new, changed and removed. For a dashboard that exists, they can answer "always in this conversation".
- **Nothing more is needed than the rules it has.** It can only add objects that it may read, and change dashboards that it may change. A new dashboard needs the permission `create` of the one who asks, and a change needs `edit`. The hub checks both.
- **What somebody said yes to is what is saved.** If the dashboard has been changed since the agent read it, the agent must read it again.
- **A tile with something that the agent may not see** stays, and the agent is told that it is there, but not what it is.
- **In a free layout,** an agent can add tiles below the others, but not move them. People place them.
- **It does not remove a dashboard,** or choose between a grid and a free layout.

The object `Dashboards@1` of the app has the call `arrange`, which works out the tiles and their places, and changes nothing. It has the tag `system`, so agents only use it through the tools.

### 14.17 Scenes

A scene is how a group of things should be, such as "Evening" in the kitchen. MiXion has its own, so they work for everything that has ins, wherever it comes from. The server of the app Dashboards runs them.

**An object with the type `Scenes@1`** is a group, such as "Light in the kitchen". It knows its members, and what each of them does in each scene.

| Port | What it is for |
|---|---|
| call `choose` | use a scene, by its name. Both sliders then begin again |
| in `brightness` | for the whole group, in percent of what the scene says. 0 turns the lamps off |
| in `colorTemperature` | for all lamps that have it. Not set means as in the scene |
| call `save` | make a scene, or replace it, from how the members are now |
| call `forget` | remove a scene |
| out `scene` | the one that was chosen last, or empty |
| out `isChanged` | a slider has been moved since |
| outs `scenes`, `members` | the names of the scenes, and what belongs to the group |
| out `values` | a detail: what each scene says |

- **What a slider changes counts until a scene is chosen again.** `save` keeps it.
- **The sliders only change lamps that are on in the scene.** A blind in the same scene stays where it is.
- **Without a scene,** the sliders begin from how the lamps are when the first one is moved.
- **A member that is offline is left out,** and is not set when it is back. A lamp that returns in the night must not turn itself on.
- **Nothing is set after a restart.** The lamps may have been changed since.

**What belongs to a group is decided elsewhere,** by the object `ScenesMaker@1` with the calls `make` and `setMembers`. It has the tag `system`, so an agent cannot use it (14.7). Otherwise one that may choose a scene could put any device into the group, and control it that way.

## 15. Decisions

| Topic | Decision |
|---|---|
| Name | MiXion in text, `mixion` in code; packages under `@mixion` |
| Common word for ins, outs, events and calls | port |
| Parents per type | one or more |
| Streams | ordinary ins and outs, no separate section |
| Compatible additions to a type | keep the version number |
| Unknown options in a type definition | ignored with a warning |
| Identity | UID plus random key, approved with a code |
| What is approved | sharing a type, not defining it |
| People | one administrator in version 1; permissions belong to identities, so users can be added |
| Updates | whole value first, then changes, `null` deletes |
| Source goes offline | keep the last value, marked stale; Fallback is a node |
| Long lists | the provider chooses a `map` or a `Collection`; the SDK keeps pages up to date |
| History | requested through the core, stored by the Recorder app or the owner |
| History followed by live data | one SDK call, `follow` |
| Where flows run | in a separate flow server, part of the flow app |
| Setting a linked in by hand | allowed until the link sends a new value, unless the link is exclusive |
| Several links to one in | one value to follow, but any number of events |
| Saving content, such as flows | persistent objects, saved by the hub |
| Links inside one device | its own business; the hub treats all links the same |
| Where a flow runs | chosen by the user; one flow server for now |
| Code written in the editor | needs the permission `code` |
| Files and commands for AI agents | asks each time; saying yes needs the permission `system` |
| Whose permissions an agent has | those of whoever asks it, within its own rules; checked by the hub |
| Using and changing something | two permissions, `control` and `edit` |
| Harnesses made by others | a fixed version in a plugin, configured with their own normal files |
| Operators | MiXion objects, created from offers |
| Editing flows | draft, then deploy |
| Language | Bun and TypeScript |
| Media transport | WebSocket or direct URL |
| Sound | samples of 16 bits with any rate and number of channels; each piece tells its format |
| Video | each picture tells its format; JPEG first, then H.264 |
| Models for speech | objects from any plugin; the one with the highest priority that is ready is used |
| Voices | a sample, its text and settings for each model, which belong to the app Audio |
| Finding the hub | mDNS, or a fixed address |
| Certificates | MiXion's own, with a file to install on each tablet, or from Let's Encrypt for a domain name, with port 80 open |
| Repository | one repository for MiXion; plugins may have their own |
| Settings of plugins | filled in by the administrator in the browser, stored by the Host; secrets are never shown again |
| Plugins | background program, web app and operators in one format, also used by our own apps |

### Still open

| Question | Proposal | Needed before |
|---|---|---|
| Trademarks | search the EU and Danish registers for "MiXion" | publishing or selling it |
