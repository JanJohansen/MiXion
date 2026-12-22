# Values, updates and history

A part of the [design](../DESIGN.md), which tells where each section is.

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
- Inputs work the same way, so two people can edit different parts of the same struct or map. If they change the same field, the last change wins.

### 6.2 Stale values

Every value has a `stale` flag. When the object behind a value goes offline, the last value is kept and marked stale. The flag follows the value through links.

The output of a node is stale if any input that it depends on is stale. If something else should happen, the flow uses a **Fallback** node, which replaces a value that has been stale for a given time. This keeps the fallback visible in the diagram, instead of hidden in a link setting.

### 6.3 Long lists

Changes are cheap, but the first complete value is not: 5,000 titles at 300 bytes each is 1.5 MB per subscriber. **The provider decides** how to offer a list:

| Provider offers | Suits | Example |
|---|---|---|
| a `map` output | up to a few hundred entries | TV channels, playlists, lights in a room |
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

Live pages come later, as an added `watch` call with the same arguments as `query`. It returns a temporary object with the page in a `map` output, so changes are sent as described in 6.1. The provider removes the object when its last subscriber leaves. Adding the call does not change the version of `Collection`.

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
- **A page has at most 500 entries, and about 500 kB.** The hub refuses a message above 1 MB, also from the owner, so entries with long texts come in more pages. A page has at least one entry.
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

- The rules are an input of the type `map` on the Recorder, so any editor can change them. The flow editor and Explorer can offer "Record this port" as a simple choice that adds a rule.
- `minInterval` is in seconds and applies to values only. Every event is stored.
- If several rules select a port, it gets the longest time and the shortest interval of them.
- A rule for a type does not select the nodes inside flows, which are internal objects. They can be recorded one by one.
- Limits matter: 100 ports recorded once a second give 8.6 million entries a day, which is about 200 MB.
- When a rule is removed, what it has recorded is kept until its days have passed. `forget` deletes the history of a port at once.
- The value that still holds when its days have passed is kept, since it is true until the next one.
- Recording counts as a subscription, so a recorded sensor keeps sending even when nobody is watching.
- The Recorder has only what happened while it was running. A gap is the time for which it does not know the value: while it was stopped, or the port was offline or stale. If it comes back and the port still has the same `run` and `seq`, nothing was missed, and there is no gap.
- Its type is `Recorder@1`. The output `rules` tells for each rule how many ports it selects, who made it, and the `error` if there is one. `ports` and `size` tell how much it does.
- Averages per hour or day, for graphs over long periods, come later.
