# Objects, the API and links

A part of the [design](../DESIGN.md), which tells where each section is.

## 7. Objects

### 7.1 Descriptor

This is all that discovery sends:

```json
{
  "id": "esp32-a1b2c3/ceiling",
  "type": "Lamp@1",
  "lineage": ["Lamp@1", "Switchable@1"],
  "name": "Ceiling light",
  "description": "Above the dining table",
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

- **Id:** the client's UID plus a key chosen by the owner. It is stable across restarts, and the hub can verify ownership because the first part must match the connected client. Without a key, the SDK generates a temporary one. A key may not contain spaces or `#`, since `#` separates the object from the port in a reference such as `esp32-a1b2c3/ceiling#outs.on`.
- **Description:** optional, and tells what this object is for. Its owner sets it, as it sets the name. It is left out if there is none, and the description of the type is then shown instead. People read it in the Explorer and the flow editor, and models read it when they look for objects (14.7).
- **Tags and labels:** tags belong to the type ("light"), and labels belong to the object ("kitchen").
- **Parent:** groups objects, such as the channels of a mixer. This is how an object gets a variable number of parts, since the ports of a type are fixed.
- **Scope:** `local` stays in the page or process, `lan` reaches the hub, `public` may pass the gateway.
- **Internal:** left out of discovery unless the query asks for it. Used for the objects that a flow has created, so a search for switches does not return hundreds of them.
- **Created:** the object was made from an offer (7.2).
- **Persist:** the hub saves the object (7.3).
- **Recorded:** the ports whose history somebody keeps (6.4).
- **Disconnects:** the object is marked offline at once, with the time in `offlineSince`, and removed after 10 seconds. If the hub itself crashed, the time is when it started again, since nobody knows better. If it has links or recorded history, or is persistent, it stays listed as offline. An editor can then still show it, and its history can be read.

### 7.2 Offers: creating objects on request

Some objects do not exist until somebody needs them: a Delay, a harness for a session, a player for one Plex title. A client **offers** the types it can create:

```ts
hub.offer("time.Delay@1", { label: "Delay", category: "Time" }, node => {
  // called once for each new object
});
```

Offers can be discovered, so **an editor's palette is simply the list of offers plus the list of live objects**. Node types in a plugin appear in every editor as soon as the plugin is running.

Created objects are ordinary objects. They can be inspected, linked and monitored like any other. Their starting values are given as inputs, which also serve as the node's settings. An input without a link shows an editable field.

**Removing objects:** others can remove an object that was made from an offer, and an offline object that is still listed because of its links or history, or because it is persistent. Whoever has `admin` can remove any object that is offline. If its owner shares it again, it comes back. Any other object can only be removed by its owner.

Secrets such as API keys must not be inputs, since others could read them. They belong in the connector's own configuration.

### 7.3 Persistent objects

Some objects hold content that somebody has made, such as a flow. An object that is shared or created with `persist: true` is **saved by the hub**, so its owner needs no storage of its own, and everything is in one backup.

```ts
const note = await hub.share("acme.Note@1", { key: "shopping", persist: true });
```

- **Saved:** the descriptor, and the values of all inputs and outputs except those with `persist: false`. Streams and events are never saved. They belong in the history.
- **When the owner returns,** it gets the saved values before others see the object. They replace its starting values. A restored output is marked stale until the owner sets it, since it may no longer be true.
- **Objects made from an offer are created again** when the owner offers the type. `offer` answers when they are back. An offer can also make everything created from it persistent.
- **Changes are saved about once a second.** A power cut can lose the last second.
- **Removing the object deletes what is saved.**
- Setting an input on an offline object still fails.
- The hub saves at most 4 MB for each object, and 1000 objects for each client. Something that changes often, such as a measurement, should have `persist: false` or be recorded instead.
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

const stop = mic.outs.audio.listen((frame, { time, seq }) => play(frame));
for await (const { data } of mic.outs.audio.open({ maxLatencyMs: 200 })) play(data);

speaker.ins.audio.listen(play);                            // what the input is linked to
```

`text` gives strings, `records` gives values of their type, and `audio` gives samples as an `Int16Array` with their rate and channels. `video` gives pictures as `{ format, data }`, and `bytes` gives bytes. An object whose type is not known has its streams in `object.port("outs.audio")`.

**Call outputs**

```ts
await hub.link(tool.callers.run, weather.calls.tell);

const { text } = await tool.callers.run({ text: "tomorrow" });   // only the owner of `tool` can do this
```

The object that is called, and its answer, are those of the link. Without a link, the call fails with `not_linked`.

**Lists and history:** see 6.3 and 6.4.

**When something goes wrong**

- A call is delivered at most once. If the connection breaks, the caller gets an error and the SDK does **not** try again, since repeating "open the garage door" could be harmful.
- Setting an input on an offline object fails with `offline`. It is not saved for later, so a lamp does not suddenly react to something from yesterday.
- **A call ends with `timeout` after 30 seconds,** or after the `seconds` that the type of the callee defines (4.1). The owner is not told that the caller has stopped waiting.
- Work that takes a long time should not be one long call. The call returns a reference to an object that shows progress in its outputs, and has a `cancel` call. The exception is a call whose caller can do nothing without the result, such as an agent that uses a tool. Such a call has `seconds`. If the connection breaks, the result is lost, so the callee should also have an event or an output with the result, if others need it.

`defineType` infers the port types in TypeScript, so known types get completion and compile-time checks. Types discovered at run time use the same handles and are checked when used.

## 9. Links

| Link | What it does | How many |
|---|---|---|
| output → input | the input **follows** the value | one for each input, unless it is `multi` |
| event → input | the input is **set once**, as if by hand | any number |
| event → call | the call is made, and the result is discarded | any number |
| call output → call | the call is made, and the call output gets the result | one for each call output, and any number for each call |

- The types must match as described in 5.2.
- **Event to call:** the event's data must match the call's arguments. A call without required arguments accepts any event. Two buttons can thus be linked to the `toggle` of one lamp.
- **Call output to call:** the arguments are matched as the data of an event is. The result must match in the opposite direction: each value in the result of the call output that has no default must be in the result of the call, and the types of all values that both have must match. Values that the call output does not have are left out.
- **A call output has one link,** since two calls would give two results. A call can be linked to any number of call outputs and events, since each caller gets a result of its own.
- **A call through a link is made by whoever made the link,** also from a call output. The one who made the link needs `read` for the object with the call output, and `use` or `edit` for the call (12.3).
- **If a call through a link fails,** the link shows the problem until the next call succeeds. A call output also gets the error.
- **Event to input:** the event's data must have exactly one field, and the type of that field must match. An input with `multi` combines values that it follows, so events cannot set it. A button without data needs a Send in between, which holds the value to send.
- An event happens once and is not repeated after a restart, so the latest one wins. With several *values* for one input, the result would depend on which client answered first. That is why an input follows only one.
- **An input keeps the value of an event.** When an event sets an input, the value of the event becomes the state of the input. The event is then over, but the input keeps the value until something else sets the input.
- To turn a *value* into an event, use an OnChange.
- A link is stored in the hub. It stays after the client that made it has gone, and continues when an offline object returns or the hub restarts.
- **A linked input can still be set by hand.** The lamp in a flow can be switched off in an app, and stays off until the flow sends a new value. The link shows that it is overridden.
- Where this is not wanted, the link is made with `exclusive: true`. Setting the input directly then fails with `port_linked`, and it can have no other link.
- The hub treats all links the same. What a client does inside itself, such as a button that also controls its own lamp, is its own business.
- An output sends only when its value changes. The hub also limits the update rate per port.
