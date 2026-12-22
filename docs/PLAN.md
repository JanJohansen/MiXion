# MiXion plan

All next steps are here: what can be chosen now, what the user does, what must be decided, what nobody has tried, and what comes later. [STARTFROMHERE.md](STARTFROMHERE.md) tells where the work stopped.

## Choose what is next

Nothing here has been begun. The user chooses, and each row can be done without the others.

| Number | What | What it needs first | More |
|---|---|---|---|
| 1 | **The tablet in the kitchen:** a real dashboard with lamps, a scene, the temperature, the humidity and an agent | the user, at the tablet. Help can be given meanwhile | [What the user does](#what-the-user-does) |
| 2 | **How values are transported:** what the hub does with each value, and whether one subscription can serve many subscribers | a missing section of the design, then a discussion. The user may have an idea | [How values are transported](#how-values-are-transported) |
| 3 | **Functions, scripts and property editors,** the last step of the refactoring | a design to agree on | [Functions, scripts and property editors](#functions-scripts-and-property-editors) |
| 4 | **Try the newest parts with a real model:** call outputs, long sessions with Pi, and scripts that forget `.value` | the graphics card, so ask the user before a model is loaded | [Not tried yet](#not-tried-yet) |
| 5 | **Small improvements,** each done in one session | the answers to the questions | [Questions to be answered](#questions-to-be-answered) |
| 6 | **Something larger,** such as a reverse proxy, users and groups, or films | a design to agree on | [Later: larger things](#later-larger-things) |

Before all steps were gathered here, the agreed order was 1, 2 and 3.

## What the user does

1. **Make the dashboard for the tablet in the kitchen.** The tablet is let in, has the certificate, and has talked with an agent, and MiXion is an app on it. The dashboard has been tried in a pretended kitchen, at the size of the tablet and with touch (`tablet.mjs`). Left is the real one: a group with the lamps and a scene, and a dashboard with the group, the temperature, the humidity and an agent, and maybe a panel with a slider for each lamp, see the [guide](userguides/GUIDE.md).
2. **See that everything works after the conversion for step 5,** which was done on 2026-12-22. Agents, voices, flows, dashboards and approvals were kept, and the old sessions were left out.
   - Start MiXion with `bun mixion start`, and load the page again on each tablet and in each browser.
   - Flows that were exported to files before must be converted too, with `bun mixion convert <file>`.
   - Remove `backups/2026-12-22-before-step-5-files` when everything works, since it has keys and passwords. It has the three files from before this conversion. **The way back** is the commit `72d5a0f` together with these files.
   - `plugins/pi/conversations` and `plugins/basic/pictures` in the data folder have what is left of the old sessions. They can be removed.
3. **Update flows with the node Tool,** if there are any. The node shows an error since step 6. Choose the node, press "Update this node", remove the link to `answer`, and link `run` to what gives the answer, such as `send` of Text. Then deploy the flow.
4. **Clean up after the first conversion:**
   - Remove `backups/2026-12-22-before-convert-files` when everything works, since it has keys and passwords. It has the three files from before the conversion. **The way back** is the commit `7b7407f` together with these files.
   - Remove `backups/2026-12-22-074808.unfinished` too. It is the backup that was stopped.
5. **Approve Pi again** in Administration, if it has not been done since 2026-12-19. It asks for a permission to act for whoever asks. Until then, its agents do not answer.
6. **Turn on the microphone and the speaker** in Settings, in each browser that flows use or that you want to talk with. A flow that speaks in a browser is silent until then. If it is denied, approve the browser again.
7. **Deploy the flows again,** one by one. Those from before 2026-12-19 may do everything. After a deploy, a flow may do what the person who deployed it may do.

## Questions to be answered

1. Should a person be able to write a description where the name of an object is changed, such as for a flow, a dashboard or an agent? The owner of an object can set a description (DESIGN 7.1), but the UI has no field for it, and the calls `rename` of our own types only take a name.
2. Should `flow_draft` tell an agent which nodes have no links? Suggested: yes. A draft that lacks links has no errors, so a model deploys a flow that does nothing. Three of the four wrong flows after steps 2 and 4 of the refactoring were made like that, see [MEASUREMENTS.md](MEASUREMENTS.md). The same tool also shows a wrong name when a link has a node without a port: `bedroom-window` becomes `bedroom-windo`, since `splitEnd` in `packages/agent/src/flow-content.ts` expects a dot.
3. Should `bun mixion convert` only copy the files that it changes, instead of making a backup of the whole data folder? Suggested: yes. The audio models can be downloaded again, and the backup of 2026-12-22 was stopped since it took too long. DESIGN 13.7 must then be changed.
4. Should there be a theme editor, where somebody chooses colours, first of all the yellow of lamps that are on (`--lit`)?

## What is built

The steps, with what each should do and how it was tested, are in [archive/STEPS.md](archive/STEPS.md).

| Step | What | Design | Left |
|---|---|---|---|
| 0 to 2 | the repository, types, objects in one process | 4 to 9 | names, a review of the API |
| 3, 4 | the hub, the network, the Host, the Explorer | 13, 14.1 to 14.3 | |
| 5 | clients, permissions, certificates | 12 | a kiosk browser |
| 6, 6b, 6c | flows, functions, scripts, versions, files to share | 11 | |
| 7 | Energinet, Home Assistant, administration | 14.2 to 14.5 | |
| 8 | the Recorder, backup | 6.5, 13.6 | |
| 9A | chat with AI models, Pi, MCP | 14.6 to 14.10 | |
| 9B | streams | 10, 13.3 | |
| 10 | audio and voice | 14.11 to 14.14 | two tasks |
| 11 | video from cameras | 14.15 | the large stream |
| 11B | flows and nodes that an agent makes | 11.10 | |
| 11C | the new look | 11.2, 14.2, 14.18 | |
| 11D | dashboards, scenes, agents that act for a person | 12.3, 14.16, 14.17 | a tablet in the kitchen |

## Not tried yet

- **MiXion as an app** on an iPad. Does it need an approval of its own? On Android it works, also with an address at home
- **A kiosk browser** on a tablet. Does it open MiXion without a warning? Chrome on Android does, with the certificate, and can talk with an agent. Step 11D is done when a tablet in the kitchen can choose a scene, change its brightness and colour temperature, show the temperature and the humidity, and talk with an agent
- **The real Let's Encrypt,** and the steps for UniFi in its guide. Only a pretended authority has been used
- **Dashboards** with real lamps, also the panels and the slider that turns a lamp on and off, and one made by a real model in a browser
- **The new look** of the apps, of dashboards and of the flow editor, and sessions as they are since step 5, in daily use at home. The user has not said yet how they work
- **Call outputs** at home, and with a real model
- **A session with Pi that has become larger than the context** (DESIGN 14.9), and **a script that forgets `.value`** (DESIGN 11.4), with a real model. Both were corrected on 2026-12-22
- **A picture** to a real language model from Chat, and how much such a model thinks
- **Agents and harnesses as nodes** with a real model, and `AskAgent` and `ai.Tool` too
- **MCP** with Claude Code or a real model
- **OpenRouter** with a key, chatting through Ollama, logins, and Linux
- **The guide,** followed from the start by somebody else

## Left from the steps that are built

- **Names** (step 0): register the npm scope `@mixion`, the GitHub organisation `mixion-dev` and the domain `mixion.dev`. All were free on 2026-12-13. Search the EU and Danish registers for "MiXion" before it is published or sold
- **A licence for MiXion.** Then check FAAD2 in the connector Cameras, which is GPL-2.0, OmniVoice, which may not be used commercially, and the other parts
- **A review of the API** (step 2), before others make plugins
- **Voice** (step 10): copy a voice with Pocket by Kyutai, which needs a token from an account that has accepted the terms. Compare how the models sound. Cut a noise before the first word from what a model says
- **Cameras** (step 11): the large stream as a higher quality, when the small one is not good enough, and a choice between them
- **Time of day:** sunrise and sunset

### Controls on nodes

- Names and colours for the lines of a graph that somebody chooses
- The history of on and off, such as from a motion sensor, in a graph
- "History" in the Explorer also when the owner has it, and not only the Recorder
- A template for the whole node, where the plugin decides where ports and controls are, and which are shown
- Nodes whose ports depend on a setting. Their program decides that, not the page
- The same controls on dashboards

## Later: larger things

### Functions, scripts and property editors

This is step 7 of the [refactoring](REFACTORING.md), agreed on 2026-12-22, and it needs a design first:

- "New function" and "New script" are node types in the palette, instead of two buttons. Each function or script stays a node type of its own, which is then offered in the palette
- An interface through which the flow editor asks a plugin to create, change and remove node types from source code, such as for Python. The flow server implements it for TypeScript
- A property editor for a type, as an optional part of a plugin's `controls` next to `body`. It is shown in the right pane of the flow editor and in the Explorer, together with the standard form for the settings that it does not handle
- A shared code editor with IntelliSense, based on Monaco and served once by the Host. Python also needs a language server, which the plugin runs
- Scripts can mark their outputs as stale. Today a script can see that an input is stale, but its outputs look as if they were new. A function does this by itself
- **Proposed on 2026-12-22, and not yet agreed:** when a person saves a function or a script, the editor offers to update all nodes with that type at once. Today, saving makes a new version that only the node it was opened from gets, unless the person chooses "Update all nodes with …, in all flows" in the form ([DESIGN 11](design/flows.md), "Versions")

### How values are transported

**To be discussed,** as the user asked on 2026-12-22. The user may have an idea for how one subscription can serve many subscribers.

1. **Write the missing section of the design first,** as 13.8 in [network.md](design/network.md): what the hub keeps in memory, how it finds an object, a port, a subscriber and a link, and what one update costs. Today only the code tells this, in `packages/core/src/broker.ts` and `feeds.ts`, and for the SDK in `packages/sdk/src/remote.ts`. [DESIGN.md](DESIGN.md) and [README.md](README.md) must lead to the section.
2. **Measure** with `scripts/load-test.ts` before anything is changed: many subscribers to one port, many subscriptions from one page, and many links.
3. **Then discuss these places,** which were found by reading the code:

- **In the SDK,** listeners share a subscription only if they use the same handle and no `maxHz`. Each `discover`, `hub.object` and `create` makes handles of its own, so two components that show the same port usually have two subscriptions, and the value is sent twice on the same connection.
- **In the hub,** each subscription compares and serializes the value by itself, also when many of them send the same.
- **Links are found by going through all links,** for each `set`, for example. There is no index by port or by object.
- **A link between two nodes of the same flow** goes from the flow server to the hub and back.
- **Rules for single objects and rooms, when users come.** The hub looks only at types when it checks a permission. The access rules of agents, which also choose objects and labels, are checked in the harness (`packages/agent`). When the hub must check such rules for each object, it may need an index for them too.

### Behind a reverse proxy

A proxy such as Nginx Proxy Manager or Caddy, on a server at home, gets certificates for all servers there. Devices then need no file for MiXion, and no port in the address. MiXion does not work behind one yet: pages are told to find the hub at port 7421, where the proxy is not.

**Proposed on 2026-12-19,** and to be explained and agreed on first:

- MiXion uses one address and one port. The Host passes `/hub` on to the hub, so a proxy needs only one ordinary entry.
- A field under System has the address that the proxy has, such as `https://mixion.<domain>`.
- Between the proxy and MiXion, MiXion's own certificate encrypts, if they are on two machines.
- MiXion then needs no certificate manager of its own. The command for Let's Encrypt stays for homes without a proxy.

**Done when** a tablet without any file can talk with an agent through the proxy, and the approval shows the address of the tablet and not of the proxy.

If port 80 should not be open, there are other ways to a certificate, also for `*`:

- **Another DNS provider answers for one record.** A CNAME, added once by hand, points `_acme-challenge.home.<domain>` to a name at a provider that programs can change, such as deSEC. A program such as `lego`, or the proxy, gets the certificate.
- **A record that is added once and stays,** which Let's Encrypt is preparing. They have given no date.

### MiXion on a server with Docker

MiXion has only been tried on Windows. What needs the graphics card must stay where the card is: model providers are reached by their address, but OmniVoice and starting Seppia expect the same machine as MiXion.

### Users and groups

Today a browser is approved as a client, with a profile. DESIGN 12.4 has prepared for users, and this needs a design of its own before it is built, since it decides who can open a door.

- **Agreed on 2026-12-18:** each person can log in, and each tablet has a user of its own. People use a password, and a short PIN to change the user on a tablet that is approved.
- **A user belongs to groups,** such as Family, Tablets and Guests. A group has permissions, dashboards and apps, and a user has what their groups may do together.
- **Permissions can be given for rooms** and for single objects, and not only for types. They use the same kind of rules as agents do.
- **A client must still be approved first,** so that a stranger on the network cannot try passwords.

**Done when** a tablet that is logged in as a guest can use the light in the living room, and can neither see nor open a lock.

### Films and Plex

The direct route with temporary URLs, a video library, then Plex, and long lists through `Collection`.

**Done when** a film can be paused and searched through without affecting another viewer, a camera and a film can be linked to the same player type, and a library of 5,000 titles can be browsed without downloading all of it, in a page that follows its changes.

### GitHub Copilot and Claude

Both as harnesses, and with the subscription of whoever is logged in. [archive/AI.md](archive/AI.md) has what was tried (section 2), what their terms allow (section 3), and how each part of them fits our objects (section 8). Trying the MCP server with Claude Code belongs here too.

### Internet gateway

A public hub, an outbound connection, and approval for each object (DESIGN 12.5).

**Done when** only approved objects can be discovered from outside, and closing the last outside viewer stops the stream from the LAN.

### ESP32

A small client that connects, asks for approval, and shares a lamp and a sensor. It shows whether the protocol is simple enough for small devices.

**Done when** a real board can be approved and controlled, and recovers after power and Wi-Fi loss.

## Later: smaller things

**Flows**
- Finding where an object is used: the Explorer shows the flows in which the object is represented by a node, and jumps to that node in the flow editor
- Drawing flows on a phone. A computer needs a proper place to work first, and maybe a tablet
- Flows as nodes in other flows, and several flows open as tabs
- Several flow servers, with a choice of where a flow runs. An ESP32 could be a small one, with the node types in its firmware
- Each flow in a process of its own, with its own key
- Loop detection: stop code that never ends, and find links that go in a circle through devices or several flows. Today, only a loop in one flow is found

**Agents**
- **Access rules for single ports,** left out on 2026-12-22, since rules for whole objects are enough for most. An access rule could then also have a list of ports, and a call that a rule names could become a tool of its own, which always has the id of the object as an argument. To be decided first is which rule decides when one has the object and another has the port
- **A property editor for access rules,** where several objects can be selected at once, and one rule is written for each
- Rules that several agents share, and a way to choose them by type or room in Chat. Today there is one choice for everything, and others are written in the Explorer
- A limit on how many sessions work at the same time, for each model provider, and on how many model requests one message may lead to
- Skills that are linked in a flow, other names for instructions and skills, and skills for a harness on another machine
- An agent that makes whole plugins

**Dashboards**
- Panels that an agent makes, and tiles that it moves in and out of them
- Whether a camera fills its tile or shows the whole picture, saved as a setting of the tile

**Audio, video and phones**
- Talking through the doorbell
- Nodes for a microphone and a speaker that are connected to a machine, without a browser
- A node that records audio, and recording of audio and video
- Talking with MiXion from an Android phone, and from an Android watch
- Tablets with a kiosk browser: turning the screen off and on by itself, and the sensors of the tablet as objects, perhaps with MQTT
- `follow` for `records`, and a choice of formats and quality for streams (DESIGN 10)
- WebRTC, if measurements show a need

**Plugins**
- A plugin browser: find plugins in a list, and see what they are before they are installed. Implement a plugin registry somehow - maybe on github?
- **The Host should try again when Windows refuses to replace a file for a moment.** On 2026-12-22, a browser test failed once because `plugins.json.new` could not be renamed (`EPERM`), probably since another program had the file open. The Host then starts no plugins until MiXion is restarted
- Management of plugins in the browser: install from an address, update and remove, also with the settings and stored values of the plugin
- Publishing: a way to offer locally developed plugins, with versions that can be checked, and the SDK on npm
- A plugin for MQTT, for any device or program that uses it

**Data**
- Averages per hour or day from the Recorder
- Recorder to influxDB interface to allow use of influxDB (maybe with Grafana) - or could interface Grafana directly to MiXion recorder?
- Live pages sent by the provider, instead of read again by the SDK

## Main risks

| Risk | What we do |
|---|---|
| The type system grows too complicated | Keep the value types and matching rules in DESIGN 5 fixed for version 1 |
| The API is awkward in practice | Review it before others make plugins |
| Plugins, functions and scripts can do anything the flow server can | Administrator only, approval at installation, separate processes later |
| Certificates are a nuisance on a LAN | Several ways to get one (DESIGN 12.6) |
| Wi-Fi stalls over WebSocket | Measure, and add WebRTC if needed |
| One hub is not fast enough | Moving the hub to Rust affects only `packages/hub` and its copy of the core. Clients stay the same |
| Data is lost when a disk fails | One command backs up everything, but somebody must run it |
| History fills the disk | Every rule has a limit in days, and the Recorder reports its size |
| The hub fails and everything stops | Fast restart and automatic reconnect; clustering is not in version 1 |
