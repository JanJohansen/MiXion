# MiXion plan

Status: draft 5, 2026-12-13. The design is in [DESIGN.md](DESIGN.md). Steps 0 to 4 are built, except that the names in step 0 are not registered. The API review in step 2 is still to be done. Step 5 is built, except that it has not been tried with a phone and a certificate that the phone trusts. Step 6 is built. Steps 6b and 6c are built. Steps 7, 8, 9A, 9B and 10 are built. Of step 11, the camera is built, and films wait. Step 11B is built, except that no real model has been measured. Step 11C is built, and 11D is built, except that it has not been tried on a real tablet. [PROPOSALS.md](archive/PROPOSALS.md) has the details. [STARTFROMHERE.md](STARTFROMHERE.md) tells what is next.

## Approach

The order puts the hardest things to change first: the type system and the API. Both can be built and tested in one process, without a network. Each step ends with something that runs, and a check that shows it works.

## Planned layout

```
mixion/
├── docs/
│   ├── DESIGN.md
│   └── PLAN.md
├── packages/
│   ├── core/          types, matching, objects, updates, links, permissions; no I/O
│   ├── sdk/           createHub(), WebSocket client, reconnect
│   ├── hub/           Bun server, SQLite, gateway
│   ├── host/          installs and runs plugins, serves web apps
│   ├── ui/            Vue components that the web apps share
│   ├── agent/         what all harnesses have in common
│   ├── speech/        what all models for speech have in common
│   └── protocol-tests/  test cases as JSON, for clients in any language
├── apps/              each in plugin format
│   ├── home/          the page around all web apps, with administration
│   ├── explorer/      browse, control, link
│   ├── flow/
│   │   ├── server/    runs flows and operators
│   │   └── web/       flow editor
│   ├── recorder/      stores history for selected ports
│   ├── basic/         the smallest harness, without tools
│   ├── chat/          conversations with AI models, agents and the session manager
│   └── audio/         microphones, speakers and voices
├── operators/         packages of nodes for the flow editor
│   ├── graph/
│   ├── logic/
│   ├── math/
│   └── time/
├── connectors/        Energinet, Home Assistant, Seppia, Plex, AI models
├── templates/
│   └── plugin/        example with server, web and operators
├── plugins/           ignored by Git: plugins from other repositories
├── examples/
└── firmware/          ESP32 client
```

Tools: Bun workspaces, `bun test`, TypeScript in strict mode, and Vue 3 with Vite for the web apps.

`packages/` must never depend on `apps/`, `operators/` or `connectors/`. This keeps the hub free of knowledge about flows, and means any app or connector can be moved to its own repository later. All folders except `plugins/` and `firmware/` are Bun workspaces. DESIGN 14.3 explains why `plugins/` is not.

## Steps

### 0. Repository
Register the npm scope `@mixion`, the GitHub organisation `mixion-dev` and the domain `mixion.dev`. All three were free on 2026-12-13. The GitHub name `mixion` and `mixion.com` are taken.

Move these documents, set up the workspaces, tests and automatic checks. Add a `CLAUDE.md` that points to the two documents and states the main rules, so later work follows the design.

**Done when** an empty test runs in every package, and an automatic check stops `packages/` from depending on `apps/`.

### 1. Types
Definition format, value checking, inheritance, version comparison and merging, matching, type variables, standard types.

**Done when** tests cover every row in the tables in DESIGN 4.4, 4.5 and 5.2, including:
- two parents with conflicting ports are rejected
- an addition to a parent that clashes with a child is rejected
- an old and a new `Lamp@1` can be registered in either order, with the same result
- linking a `boolean` to one `$T` port makes the others `boolean`, and removing the link frees them

The test cases are stored as JSON, so clients in other languages can use the same ones.

### 2. Objects in one process
Sharing, discovery, ins, outs, events, calls, changes, stale values, links, offers, and the typed API. Also sequence numbers, the `history` request answered by the owner, and `follow`, since these are hard to add later.

**Done when**
- a demo page has two independent components that find each other by type
- a client uses an object whose type it has never seen, through `describe()` only
- an object with no subscribers causes no value traffic
- random sequences of changes give every subscriber the same value as the owner, including when changes are combined for a slow subscriber
- `follow` on a port with constant new events delivers every event exactly once, in order
- an in with a link can be set by hand and follows the link again at its next change, while an exclusive link refuses it
- every set and call shows the identity behind it

**Review the API here**, before the network is added. Changes are still cheap.

### 3. Hub and network
WebSocket protocol, SDK transport, reconnect, offline handling, slow clients, stored links, and `Hub@1`. The hub has no approval yet, and listens on localhost only.

**Done when**
- the demo from step 2 works across two browsers and a Bun program, with no change to the component code
- restarting the hub restores objects, subscriptions and links
- a deliberately slow client gets the newest value and does not delay the others
- the `follow` test from step 2 also passes over the network, and after the owner restarts

### 4. Host and Explorer
The Host with the plugin format, and the Explorer as the first plugin. The Explorer is a generic web app: live list of types, objects and offers, controls generated from the type, and linking two ports. The plugin template has a `server` and a `web` part.

**Done when**
- a type defined at run time by another client can be viewed and controlled without changing the Explorer
- a new plugin made from the template shows its web app and shares an object
- a crashing plugin is restarted and does not affect the hub

### 5. Devices and permissions
UIDs and keys, approval with a code, permission checks, first administrator, the `audit` event, certificates, and finding the hub with mDNS. Permissions belong to identities, as described in DESIGN 12.4.

**Done when**
- a device cannot share, see, control or create anything beyond its permissions, including through a type with several parents
- a known UID without its key has to be approved again, and then gets its links back
- changing a permission takes effect without a reconnect
- a test adds a second kind of identity, a user, without changes to the permission checks
- a phone can open the Explorer over HTTPS without a warning

**The hub must not be reachable from other machines before this step.**

### 6. Flows
Flow server, editor, draft and deploy, monitoring of live values, and the first operator packages. Also installing plugins from other repositories, and `operators` in the template. TypeScript function blocks come last in this step.

**Done when**
- a motion sensor, OffDelay and lamp work as a flow with the editor closed
- deploying an invalid flow lists the problems and leaves the active one running
- changing one node does not reset a timer in another
- a plugin installed from another repository adds its operators to the palette, and leaves the main repository unchanged
- a lamp in a flow can be switched by hand

### 6b. Additions after trying the flows
1. **Persistent objects** in the core, the hub and the SDK. Flows and function blocks use them, and flows can be exported to a file and imported.
2. **Links from events to ins, and values at startup:** `toggle` in `Switchable`, the operators Initial, Start and Send, and settings that can be shown as inputs.
3. **Script nodes** and the permission `code`.
4. **Plugin information** in the Explorer: description, links, icon and contents.

**Done when**
- a flow made in the editor is there after the hub and the flow server have both been restarted, and the flow server has no files
- two buttons switch the same lamp, and a third sets its brightness to 20 %
- a script with a timer stops completely when its node is removed
- a browser without `code` can use a script in a flow, but cannot read its code

### 6c. Versions, and flows that can be shared
1. **Functions and scripts are equal,** and all nodes keep their version until somebody updates them: one node, or all in all flows.
2. **Named values** for calls and events in the editor.
3. **Flow files** with devices, plugins and optional code, and an import that asks what to use instead.
4. **Offline objects** show since when, and can be removed with `admin`.

**Done when**
- a changed function is used by one node, and after "update everywhere" by the others
- a flow with a function, a script and a lamp can be moved to another hub and runs there with another lamp
- a browser without `code` cannot export or import code
- an object whose device is gone can be removed

### 7. First connectors
1. **Energinet** (DESIGN 14.4), which only needs to read public data.
2. **One page for all apps, with administration** (DESIGN 14.2): approve, turn off and restart plugins, approve devices, and restart MiXion.
3. **Plugin settings** (DESIGN 14.2), since Home Assistant needs an address and a secret.
4. **Home Assistant** (DESIGN 14.5), which also involves control and many objects.

Check the current API of each before starting.

**Done when**
- a plugin can be approved, used and turned off without the terminal, and only with `admin`
- a flow uses live data from one connector to control something in the other

**At this point MiXion is useful for home automation.**

### 8. Recorder
Rules, storage in SQLite, removal of old entries, backup and restore of the whole system, gaps, and "Record this port" in the Explorer and flow editor. Values and events first. `records` streams follow with step 9B.

This comes after the first connectors, so there is real data to record.

**Done when**
- a graph shows a recorded temperature with a visible gap for the time the Recorder was stopped
- a client without `read` permission for a port cannot get its history
- the history of a device that is offline can still be read, also after a hub restart
- heavy recording does not noticeably delay other traffic through the hub
- a backup can be restored on an empty machine

**Result** (measured on one machine): a call through the hub takes 0.3 ms, and 99% take less than 2 ms, also while 5,000 values a second are recorded or history is read all the time.

### 9A. AI chat
Models, agents and conversations as objects, run by programs that others have made: Pi, GitHub Copilot and Claude. The proposal is in [AI.md](archive/AI.md), and moves to the design when it has been agreed on.

1. Model servers and a simple conversation:
   - [x] Seppia as a plugin
   - [x] finding models automatically, to fill in what is missing in the settings
   - [x] starting a model server when it is needed, and stopping it when it is not used
   - [x] a conversation without tools, and the session manager
   - [x] a chat app
   - [x] LM Studio, Ollama, OpenRouter and others with the same format
2. Pi:
   - [x] tools for MiXion's objects, with rules, and requests that a person answers
   - [x] files and commands, with the permission `system`
   - [x] its normal configuration, which it can change itself
   - [x] instructions and skills as files that objects show, also those that Pi makes itself
   - [x] a node that asks an agent, with a new conversation for each question
   - [x] a flow as a tool for agents
3. Agents outside MiXion:
   - [x] an MCP server that any agent can connect to, with a token and rules for each of them (DESIGN 14.10)

Local models are used first. GitHub Copilot and Claude as harnesses, and logging in with a subscription, come later.

This step is built, except for what is under "Later". What has not been tried is in [STARTFROMHERE.md](STARTFROMHERE.md).

**Done when**
- [x] a local model can be chosen from a list, without typing a path or an address
- [x] the same chat app and the same flow work with all of them, without code for any of them
- [x] a second browser can join in the middle of an answer and see all of it
- [x] an agent can use calls on discovered objects as tools, within its permissions, and asks a person first where it has been told to
- [x] a conversation continues after MiXion has been restarted
- [x] it works without the internet
- [x] no key can be found in a port, a log or the files of an agent

### 9B. Streams
Stream socket, relay route, start and stop on demand, realtime and reliable delivery. The first uses are the text of an answer, and `records` in the Recorder.

This is built, and described in DESIGN 10 and 13. Decided on 2026-12-15:
- **Streams are not kept.** The hub sends each piece on at once, and whoever comes later gets what follows. The text so far is in the messages of the conversation.
- **Too slow:** sound and video skip ahead. Text and records end, only for the client that was too slow.
- **A linked stream runs only while the receiver reads it.**
- The direct route waits for step 11, formats of sound for step 10, and a choice of quality for video.

**Done when**
- [x] the source starts with the first consumer and stops after the last
- [x] a slow consumer of a realtime stream loses frames but stays connected
- [x] an answer can be followed as a stream while it is written
- [x] `records` can be recorded, and their history has a gap where some were missed
- [x] the load test below has been run once

### 10. Audio and voice
Browser microphone and speaker, then speech-to-text and text-to-speech as nodes. First the whole way through a flow, then a microphone button in Chat that uses the same parts.

Decided on 2026-12-15:
- **A web app of its own, Audio,** from the same Host as the others. Each browser that has it open is an object with a microphone and a speaker, which flows can use.
- **16-bit PCM first,** about 0.8 Mbps for 48 kHz mono. The source tells its sample rate and channels, and the receiver converts. Opus, which is compressed, comes when a network needs it.
- **Several channels are possible from the start:** at least 8, for 7.1 surround, and the format must not set a limit there.
- **Push to talk:** hold the button to speak, and release it to end. Pressing it while MiXion speaks stops the speech.
- **English first.**
- **Everything must work on a processor alone.** A graphics card can be used when it is free, such as when the language model is online.
- **Sound is not kept.**

- **Models:** Parakeet for speech to text. Pocket for text to speech on the processor, and OmniVoice as the better one on the graphics card, with the same voices. Priorities decide which one is used, and can be changed by a flow.
- **What a model has learned from a voice is kept,** so that it begins to speak earlier.

It is described in DESIGN 14.11 to 14.13.

**Done when**
- [x] microphone → speech to text → agent → text to speech → speaker runs as a flow with measured delay: 1.3 seconds from releasing the button until the first sound, with a model that answers at once
- [x] the microphone is released when nobody is listening
- [x] a button in Chat does the same without a flow
- [x] a voice can be made from a recording or a file, with settings for each model
- [x] somebody has used it at home, with a real microphone and a real language model

**Tried at home on 2026-12-17:** it is quite good, and should answer sooner. OmniVoice and Qwen 35B on the same graphics card work together, but very slowly.

**Where the time goes,** measured on an i9-10900K: Pocket, which also copies voices and only needs the processor, gives its first sound when nearly the whole sentence is made. That took 0.7 seconds for a short sentence and 1.6 for a long one, and more than two threads helped little. MiXion has the model from January 2026, with the library sherpa-onnx.

**Kyutai's own program** (pocket-tts 3.3.0, for Windows and Linux) was tried on the same machine on 2026-12-17, on the processor alone and with a voice that comes with it:

| Model | First sound | Faster than it is heard |
|---|---|---|
| what MiXion has now | 675 to 1580 ms | 2.7 times |
| `english` | 88 to 104 ms | 3.3 to 3.8 times |
| `english`, quantized | 60 to 105 ms | 6 times |
| `english_18m_2026-10` | 36 to 42 ms | 12 to 15 times |
| `english_7m_2026-10` | 28 to 38 ms | 13 to 16 times |

**It is built** as the connector `kyutai` (DESIGN 14.14), with `english` and `english_18m_2026-10`. In a flow, the first sound came 0.8 seconds after the button was released, instead of 1.8 with the older Pocket. Turn OmniVoice off in Audio while a large language model runs on the same card.

Still to do:
- [ ] Copy a voice with it. This needs a token from an account that has accepted the terms, so it was only tried with a pretended program, and with the real one without those models
- [ ] Compare how the models sound. All of them stay, so that they can be compared (2026-12-17)

**Decided on 2026-12-17:** a voice may be without its text, since only OmniVoice uses it. A sample is cleaned when a voice is made, with RNNoise and an even level of speech. Speech that a model makes is not changed. Since 2026-12-18, DPDFNet removes the noise when it is installed.

### 11. Video from cameras
Live JPEG from cameras, then H.264 in a low and a high quality. Films, Plex and the direct route for them were a part of this step, and were moved to "Later" on 2026-12-18, as was talking through the doorbell.

**Agreed on 2026-12-17:** begin with one camera, the Reolink doorbell at home, which has power from a cable and sends its pictures by Wi-Fi. In this order:
1. **Through Home Assistant,** which has it already. The connector shares each camera as an object with the out `video`, and asks for pictures only while somebody watches. This works for all cameras in Home Assistant, without another password. It gives single JPEG pictures, so perhaps a few each second, which must be measured.
2. **Each frame tells its format,** as sound does (DESIGN 13.3), so that H.264 can be added without changing the type. A JPEG always has `start`.
3. **The picture is shown** in the Explorer, and by a node in flows.
4. **Cameras are off until they are turned on** in the settings of the connector, as locks and alarms are.
5. **A flow that shows it:** somebody rings, the picture is shown, and "Somebody is at the door" is said with the voice from step 10.
6. **Then H.264,** straight from the camera, for a smooth picture.

1 to 5 are built (DESIGN 11.8, 13.3 and 14.5), and were tried in a browser with a pretended Home Assistant. The real doorbell gives 3 pictures each second, so H.264 is next.

**Agreed on 2026-12-17 for H.264:** a new connector, Cameras, with a list of cameras as in Model servers, which reads RTSP from each camera itself (DESIGN 14.15). The camera in Home Assistant stays, as an object of its own. The small stream comes first, and its sound comes with it. Still to do:
- [x] H.264 from the connector Cameras, shown in the Explorer and by the node in flows. Tried in a browser with a pretended camera
- [x] The real doorbell, with video and sound (2026-12-18)
- [ ] The large stream as a higher quality
- [ ] A choice of quality, when there is more than one

**Done when** the doorbell can be seen and heard in a flow, and the camera rests when nobody watches. This works at home since 2026-12-18.

### 11B. Flows and nodes that an agent makes
Wanted since 2026-12-18. Somebody writes "Help me make a flow that …" or "Help me make a function node that …", and an agent makes it. Today, agents can use a flow as a tool, but never see or change one (DESIGN 14.7).

Agreed on 2026-12-18:
- An agent makes drafts of all flows, also those that people have made.
- To deploy is a tool of its own. It always asks a person, and shows what is different.
- When a node is missing, it may write functions and scripts, which a person reads and saves.
- People ask for it in Chat first, and in the flow editor later.

- [x] All built-in nodes say what each port is for, which an agent chooses by, and people see on the nodes (2026-12-18)
- [x] The node "Time of day" (2026-12-18). Sunrise and sunset come later
- [x] Shared values, which all flows, agents and dashboards can use (2026-12-18, DESIGN 11.9)
- [x] The tools to find nodes and read flows (2026-12-18, DESIGN 11.10, for this and what follows)
- [x] Drafts
- [x] Deploying, after a person has seen what is different
- [x] Functions and scripts. A function can be tried before it is saved
- [x] What measures how well models do it: `bun scripts/flow-models` (2026-12-18)
- [x] Measuring a real model with it (2026-12-19): `qwen4-35b-a3b` made 62 of 63 flows right, in about 4 seconds each

**Done when** "Help me make a flow that turns on the hall lamp for two minutes when somebody walks by at night" gives a draft that works, with a local model, and nothing happens in the house before somebody has said yes.

### 11C. A better user interface
Wanted since 2026-12-18. It comes after 11B, so that the agent gets its place in the flow editor and the screen is not made twice. There is a [mockup](archive/mockups/workbench.html), and the details are in [PROPOSALS.md](archive/PROPOSALS.md), section 4.

- [x] The frame, which has been agreed on: icons to the far left, a side bar that can be hidden and made wider, administration and settings at the bottom. All apps have the same side bar, and Settings has light and dark (2026-12-18, DESIGN 14.2)
- [x] A tree of flows, with folders, and other names for flows (2026-12-18, DESIGN 11.2)
- [x] Icons from Phosphor on nodes and functions, and a colour for each kind of node (2026-12-18, DESIGN 4.1 and 14.2)
- [x] The size of nodes in a flow can be changed (2026-12-18, DESIGN 11.2)
- [x] The other apps, with Settings, and on phones (2026-12-18). Flows can be opened on a phone, but are hard to draw there, which is under "Later"
- [x] "Help me change this flow" in the flow editor, which opens Chat (2026-12-18, DESIGN 11.10)

### 11D. Dashboards
Wanted since 2026-12-18. A dashboard is a page in MiXion, with an editor where tiles are dragged and made larger. It must fit tablets of several sizes, and phones. The details are in [PROPOSALS.md](archive/PROPOSALS.md), section 5.

- [x] Tiles for devices and shared values, in a grid or placed freely, with a preview while they are dragged (2026-12-18, DESIGN 14.16)
- [x] The permission `edit`, agents that act for whoever asks, and profiles (2026-12-19, DESIGN 12.3 and 12.4), which the next point needs
- [x] A flow, and an agent in it, has the permissions of whoever deployed it, and an agent can have permissions of its own (2026-12-19, DESIGN 11.5 and 12.3)
- [x] The dashboard as a node in flows, with a port for each tile that a flow decides (2026-12-19, DESIGN 7.4 and 14.16)
- [x] MiXion's own scenes, with brightness and colour temperature for the lamps. What a slider changes counts until a scene is chosen again, and "Save" keeps it (2026-12-18, DESIGN 14.17)
- [x] Making groups with scenes, and a tile for them (2026-12-18)
- [x] Graph and camera (2026-12-18)
- [x] A certificate that tablets and phones trust, which the microphone and H.264 need (2026-12-19, DESIGN 12.6). MiXion makes it, and one file is installed on each tablet, as [TABLETS.md](userguides/TABLETS.md) tells. Trying it on a real one is under "Later"
- [x] A certificate from Let's Encrypt for a domain name, with port 80 open (2026-12-19, DESIGN 12.6), as [LETSENCRYPT.md](userguides/LETSENCRYPT.md) tells. Tried with a pretended authority only
- [x] The microphone and the speaker of a browser on every page, and a button to talk with an agent, also as a tile (2026-12-19, DESIGN 14.11 and 14.16)
- [x] Dashboards that an agent makes, after a person has said yes (2026-12-19, DESIGN 14.16)
- [x] Measuring how well a real model makes them, with `bun scripts/dashboard-models` (2026-12-19): `qwen4-35b-a3b` made 17 of 18 right, in about 2 seconds each

**Done when** a tablet in the kitchen can choose a scene, change its brightness and colour temperature, show the temperature and the humidity, and talk with an agent.

### 12. Internet gateway
Public hub, outbound connection, approval per object.

**Done when** only approved objects can be discovered from outside, and closing the last outside viewer stops the stream from the LAN.

### Any time after step 5: ESP32
Small client that connects, asks for approval, and shares a lamp and a sensor. Doing this early tests whether the protocol is simple enough for small devices.

**Done when** a real board can be approved and controlled, and recovers after power and Wi-Fi loss.

### Own controls on nodes
A type can mark ports as controls, and the editor shows standard ones (DESIGN 11.7). With this, a plugin can also bring its own, such as a graph, a picture or a dial. Its nodes then have three parts: the ports, the program behind them, and the look. This is built, and described in DESIGN 11.8. The graph uses it.

Decided on 2026-12-14:
- **The code runs in the page itself,** without a sandbox, once the plugin has been approved. An approved plugin can do more than that already.
- **A control uses the ports of its own node,** and nothing else. This is the rule for how to make one, and not something that is enforced.
- **The same control works in the Explorer,** and later on dashboards, so a plugin makes it once.
- **It is below the ports and the standard controls,** which stay.
- **The ports come from the type,** and not from the page.
- A graph is the first example. It gets lists, and Collect makes a list from one value.

**Done when** a plugin in its own repository has a node with a control of its own, and a mistake in that control does not stop the editor.

Still to come:
- [x] Several lines in one graph, with names and colours (2026-12-18)
- [x] Lines that begin with what happened earlier, from the Recorder, Home Assistant or Energinet. Graph does this itself, so there is no history node
- [ ] Names and colours that somebody chooses
- [ ] The history of on and off, such as from a motion sensor, in a graph
- [ ] "History" in the Explorer also when the owner has it, and not only the Recorder
- [ ] A template for the whole node, where the plugin decides where ports and controls are, and which are shown. Wanted again on 2026-12-18, after the new look
- [ ] Nodes whose ports depend on a setting. Their program decides that, not the page
- [ ] The same controls on dashboards

### Later
- **Trying MiXion on a real tablet** with its own certificate, in Chrome and in a kiosk browser. [TABLETS.md](userguides/TABLETS.md) tells how
- **Drawing flows on a phone** (moved from step 11C on 2026-12-19). Flows are made on a computer, which needs a proper place to work, and maybe on a tablet
- **Users and groups** (moved from step 11E on 2026-12-18, prepared in DESIGN 12.4). Until then, a tablet is approved as a device, as today. It needs a design of its own first, and the first thoughts are in [PROPOSALS.md](archive/PROPOSALS.md), section 6. Agreed: each person can log in, and each tablet has a user of its own. People use a password, and a short PIN to change the user on a tablet that is approved. Done when a tablet that is logged in as a guest can use the light in the living room, and can neither see nor open a lock
- **Films and Plex** (moved from step 11 on 2026-12-18): the direct route with temporary URLs, a video library, then Plex, and long lists through `Collection`. Done when a film can be paused and searched through without affecting another viewer, a camera and a film can be linked to the same player type, and a library of 5,000 titles can be browsed without downloading all of it, in a page that follows its changes
- **Talking through the doorbell** (moved from step 11 on 2026-12-18)
- Nodes for a microphone and a speaker that are connected to a machine, without a browser
- A node that records sound
- GitHub Copilot and Claude as harnesses (AI.md, sections 2, 3 and 8)
- Trying the MCP server with Claude Code
- Talking with MiXion from an Android phone, and from an Android watch. A phone needs a certificate that it trusts (DESIGN 12.6)
- More detailed rules for agents: a way to choose them by type or room in the chat app, and rules that several agents share. Today there is one choice for everything, and others are written in the Explorer
- A limit on how many conversations work at the same time, for each model server
- `follow` for `records`, and a choice of formats and quality for streams (DESIGN 10)
- Flows as nodes in other flows
- Several flow servers, with a choice of where a flow runs. An ESP32 could be a small one, with the operators that are built into its firmware
- Each flow in a process of its own, with its own key
- Loop detection: stop code that never ends, and find links that go in a circle through devices or several flows. Today, only a loop of operators and shared values in one flow is found
- A plugin browser: find plugins in a list, and see what they are before they are installed. Implement a plugin registry somehow - maybe on github?
- Management of plugins in the browser: install from an address, update and remove, also with the settings and stored values of the plugin
- Publishing: a way to offer locally developed plugins, with versions that can be checked, and the SDK on npm
- Python function blocks
- A plugin for MQTT, for any device or program that uses it
- Tablets with a kiosk browser: turning the screen off and on by itself, and the sensors of the tablet as objects in MiXion, perhaps with MQTT
- Several flows open as tabs
- WebRTC, if measurements in steps 10 to 12 show a need
- Live pages sent by the provider, instead of read again by the SDK
- Recorder to influxDB interface to allow use of influxDB (maybe with Grafana) - or could interface Grafana directly to MiXion recorder?
- Averages per hour or day from the Recorder
- Recording of audio and video

## Load test

Run from step 9B onwards, on one hub: 300 clients, 30 streams, 200 views, and 100 recorded ports. Measure delay, memory, and frames dropped. `bun scripts/load-test.ts` does this, and the result is in DESIGN 10.

At 0.4 Mbps per view, 200 views is 80 Mbps. At 4 Mbps per view it is 800 Mbps, which nearly fills a 1 Gbps network, so low quality has to be the default for overviews.

If Bun cannot keep up, moving the hub to Rust affects only `packages/hub` and its copy of the core. Clients stay the same.

## Main risks

| Risk | What we do |
|---|---|
| The type system grows too complicated | Keep the value types and matching rules in DESIGN 5 fixed for version 1 |
| The API is awkward in practice | Review after step 2, before the network exists |
| Plugins and function blocks can do anything the flow server can | Administrator only, approval at installation, separate processes later |
| Certificates are a nuisance on a LAN | Choose the method before step 5 |
| Wi-Fi stalls over WebSocket | Measure in steps 10 and 11, add WebRTC if needed |
| Data is lost when a disk fails | One command backs up the hub, flows, settings and history; made in step 8 |
| History fills the disk | Every rule has a limit in days, and the Recorder reports its size |
| The hub fails and everything stops | Fast restart and automatic reconnect; clustering is not in version 1 |

## First delivery

Steps 1 and 2: the type system, the in-process API and a demo page. That is enough to judge whether the model feels right.
