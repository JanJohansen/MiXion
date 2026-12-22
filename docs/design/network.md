# Architecture and protocol

A part of the [design](../DESIGN.md), which tells where each section is.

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
- **Storage:** the hub keeps links, clients and permissions in SQLite, along with persistent objects (7.3), and the descriptors and types of objects that have links or recorded history. Everything else is in memory. The Recorder stores history.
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

Control messages are JSON. `hello` gives the protocol version, which is 2. Unknown fields are ignored. Normally, the hub also supports the version before, so that clients do not all have to be updated on the same day. Version 1 is an exception and is refused with an explanation, since many names in version 2 are others, and no device outside this repository used version 1.

One message per line here:

```jsonl
{"op":"hello","protocol":2,"uid":"esp32-a1b2c3","key":"...","name":"Kitchen controller","instance":"x7k2"}
{"op":"hello","protocol":2,"uid":"esp32-a1b2c3","time":1765627200000}
{"op":"type.define","id":1,"def":{"name":"acme.Lamp","version":1}}
{"op":"share","id":2,"key":"ceiling","type":"Lamp@1","name":"Ceiling light","description":"Above the dining table"}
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
{"op":"call.linked","id":23,"object":"plugin-flow/evening.tool","caller":"run","args":{"text":"tomorrow"}}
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
- The hub passes `subscribe`, `stop`, `set`, `call`, `create`, `history` and `remove` on to the owner of the object. `set`, `call` and `create` then also have `by`, which tells who is behind them, and `source` if a link did it. `by` has the `client`, and can have a `user` and an `agent`. `call` also has `may` (12.3).
- `call.linked` makes the call that a call output is linked to, and is only for the owner of the object that has the call output. The hub finds the link, checks the arguments, and sends an ordinary `call` to the owner of the callee, with `source`. The result has the `value` that the type of the call output defines.
- A `call` to a client with `act` has a `pass`. The client can send it with `set`, `call`, `create` and `remove`, and they then have `through` when they reach the owner. `"keep":true` in the result of the call keeps the pass until `{"op":"pass.end","pass":"..."}`. The op `may` with a `pass`, an `action` and a list of `objects` gives those of them that are permitted. For `create`, the list has types instead.
- `{"op":"mandate","object":"plugin-flow/evening","pass":"..."}` gives a mandate to one of the client's own objects (12.3). It can then send `"mandate":"plugin-flow/evening"` wherever it could send a `pass`, and with `link`. A link has `mandate` and `through` if it was made that way.
- With a `pass`, a harness also sends `agent`, the id of the agent that does it. It only makes a difference if an administrator has given that agent permissions of its own.
- `stored` gives the saved values of a persistent object to its owner, such as `{"ins.draft":{}}`. The owner asks before it shares the object. The hub saves what it gets from its own subscription to the ports.
- `rename` gives an object another name, another description or other labels, and is only for its owner. An empty description removes it. Its id, links and subscriptions stay the same.
- `retype` gives an object another type (7.4), and is only for its owner.
- `type.changed` tells a client the whole type after it has added something to it, if it shares objects with that type. It comes before anybody can ask for the new ports.
- `watch` reports types, offers or links with `added`, `changed` and `removed`, in the same way as `discover` does for objects.
- `in.stale` and `in.unlinked` tell the owner of a linked input what happens to the source of the link. They are not used for streams.
- `open` starts to receive a stream, and `stop` ends it. The hub sends `open` to the owner when the first receiver comes, with the number of the `channel` to use, and `stop` when the last one has left. Opening an input gives what it is linked to, also when the link changes.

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

Numbers are little-endian. A frame has at most 4 MB. `text` is UTF-8, and each of the `records` is JSON, which the hub checks. Frames are counted also when nobody receives them, so a hole in the numbers tells that something was missed. In the protocol, each value of any stream is sent in a frame of its own, also of `text`, `records` and `bytes`. Otherwise, a frame is one value of an `audio` or `video` stream.

Each stream quality has one channel number across the whole hub, so the same bytes can go to every consumer without being rewritten. A client that opens the same stream twice gets each frame once.

**Each frame of `audio` tells its own format,** so somebody can begin to listen at any time. The data begins with 8 bytes:

| Bytes | Content |
|---|---|
| 1 | format: 1 is samples of 16 bits. Others, such as Opus, get other numbers |
| 1 | channels, 1 to 255 |
| 2 | reserved |
| 4 | samples per second, for each channel |

The samples follow, one for each channel and then the next for each, in the order of WAV files: left, right, centre, low, left and right behind, left and right at the side. A frame may have no samples, such as one that only tells where speech ends. 20 ms in each frame is usual.

**Each frame of `video` tells its format too.** The data begins with 4 bytes, and the picture follows:

| Bytes | Content |
|---|---|
| 1 | format: 1 is a whole JPEG picture, and 2 is H.264. Others, such as H.265, get other numbers |
| 3 | reserved |

The size is in the picture itself. A JPEG does not need the ones before, so its frame always has `start`, which the SDK sets.

**H.264 is one picture in each frame,** in the form with start codes (Annex B) and in the order it is decoded, without B-frames. A picture that does not need the ones before has its SPS and PPS just before it, and its frame has `start`, which the SDK also sets. Whoever comes later, or has missed frames, begins at the next one, so a camera should send one at least every 2 seconds. A browser shows it with WebCodecs.

The cases in `packages/protocol-tests/frames.json`, `audio.json` and `pictures.json` show how frames, audio and pictures are written.

### 13.4 Error codes

`type_unknown`, `type_conflict`, `object_exists`, `not_found`, `offline`, `not_implemented`, `invalid_value`, `value_too_large`, `port_linked`, `link_mismatch`, `no_common_format`, `no_history`, `not_linked`, `denied`, `awaiting_approval`, `too_slow`, `timeout`, `failed`.

`not_linked` means that a call output has no link, so there is nothing to call. `failed` means that the owner could not do what a call asked for. The message says why. The other codes mean that the request did not get that far.

### 13.5 The hub as an object

The hub shares itself as `Hub@1`. Its outputs show connected clients, traffic, warnings and version, and its event `audit` reports who approved a client, changed a permission, made a link, or controlled something. The Explorer can show this without special code, and the Recorder can store it.

It also shares `Clients@1`, which only those with `admin` can see: the approved clients, those that wait for approval, the mandates, and the agents with permissions of their own.

### 13.6 Backup

`bun mixion backup [folder]` copies everything that is stored: the hub, flows, approvals, settings, the files of plugins, and the history. It can be done while MiXion runs. The backup is a folder with the same files as the data folder. `bun mixion restore <folder>` puts it back, also on another machine, and never overwrites anything.

- A backup contains the passwords in the settings of plugins and the keys that prove who a client is, so it must be kept safe.
- The code of plugins from other repositories is not in it. The backup knows their addresses and versions, and `restore` tells how to install them again.
- On another machine, the browser is not known. `--setup` gives a new setup code.

### 13.7 Data from an earlier version

On 2026-12-22, many names were changed, and later a session was divided into a session and a harness (see [DECISIONS.md](../DECISIONS.md)). Everything that is stored has names in it, so the hub refuses to start with data from before, and tells which command to run:

- **`bun mixion convert`** gives everything the new names: the data of the hub, the approvals of plugins and the history. MiXion must be stopped. The command makes a backup, converts a copy, and replaces the data folder only when everything has succeeded. The data folder from before is kept beside the new one.
- **`bun mixion convert --try <backup>`** does the same with a copy of a backup, and only prints the report.
- **`bun mixion convert <file>`** converts a file with an exported flow, and keeps the earlier file beside it.
- **A port is converted by the type of its object,** and never by its name alone. An output `problem` of a type from somebody else is left as it is.
- **Data from before the names were changed, and data from before a session was divided, are converted in the same way.** The hub's data has version 7 now, a file with a flow has version 3, and so has the history.
- **What was a session in a flow becomes a harness,** and begins a new session. Links and dashboards that use the node keep working. A port that a harness does not have, such as `usage`, is in the report.
- **Old sessions are left out,** with their pictures and the files that Pi had for them. The backup still has them.
- **Approved plugins stay approved.** Basic, Pi and Chat get the permissions that they need to use sessions and harnesses, and the report names these plugins.
- **The report tells what a person must look at,** such as a script that has the text `failed` in its code. The program does not change code.
- **A backup from before is also refused** after it has been restored, and can be converted then.
