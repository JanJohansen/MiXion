# MiXion plan

What is left to build and to try. [STARTFROMHERE.md](STARTFROMHERE.md) tells what is next.

## What is built

The steps, with what each should do and how it was tested, are in [archive/STEPS.md](archive/STEPS.md).

| Step | What | Design | Left |
|---|---|---|---|
| 0 to 2 | the repository, types, objects in one process | 4 to 9 | names, a review of the API |
| 3, 4 | the hub, the network, the Host, the Explorer | 13, 14.1 to 14.3 | |
| 5 | devices, permissions, certificates | 12 | a kiosk browser |
| 6, 6b, 6c | flows, functions, scripts, versions, files to share | 11 | |
| 7 | Energinet, Home Assistant, administration | 14.2 to 14.5 | |
| 8 | the Recorder, backup | 6.5, 13.6 | |
| 9A | chat with AI models, Pi, MCP | 14.6 to 14.10 | |
| 9B | streams | 10, 13.3 | |
| 10 | sound and voice | 14.11 to 14.14 | two tasks |
| 11 | video from cameras | 14.15 | the large stream |
| 11B | flows and nodes that an agent makes | 11.10 | |
| 11C | the new look | 11.2, 14.2, 14.18 | |
| 11D | dashboards, scenes, agents that act for a person | 12.3, 14.16, 14.17 | a tablet in the kitchen |

## Not tried yet

- **MiXion as an app** on an iPad. Does it need an approval of its own? On Android it works, also with an address at home
- **A kiosk browser** on a tablet. Does it open MiXion without a warning? Chrome on Android does, with the certificate, and can talk with an agent. Step 11D is done when a tablet in the kitchen can choose a scene, change its brightness and colour temperature, show the temperature and the humidity, and talk with an agent
- **The real Let's Encrypt,** and the steps for UniFi in its guide. Only a pretended authority has been used
- **Dashboards** with real lamps, and one made by a real model in a browser
- **A picture** to a real language model from Chat, and how much such a model thinks
- **Agents and conversations as nodes** with a real model, and "Ask an agent" and "Tool for agents" too
- **MCP** with Claude Code or a real model
- **OpenRouter** with a key, chatting through Ollama, logins, and Linux
- **The guide,** followed from the start by somebody else

## Left from the steps that are built

- **Names** (step 0): register the npm scope `@mixion`, the GitHub organisation `mixion-dev` and the domain `mixion.dev`. All were free on 2026-12-13. Search the EU and Danish registers for "MiXion" before it is published or sold
- **A licence for MiXion.** Then check FAAD2 in the connector Cameras, which is GPL-2.0, OmniVoice, which may not be used commercially, and the other parts
- **A review of the API** (step 2), before others make plugins
- **Voice** (step 10): copy a voice with Pocket by Kyutai, which needs a token from an account that has accepted the terms. Compare how the models sound. Cut a sound before the first word from what a model says
- **Cameras** (step 11): the large stream as a higher quality, when the small one is not good enough, and a choice between them
- **Time of day:** sunrise and sunset

### Controls on nodes

- Names and colours for the lines of a graph that somebody chooses
- The history of on and off, such as from a motion sensor, in a graph
- "History" in the Explorer also when the owner has it, and not only the Recorder
- A template for the whole node, where the plugin decides where ports and controls are, and which are shown
- Nodes whose ports depend on a setting. Their program decides that, not the page
- The same controls on dashboards

## Larger things

### Dashboard UI upgrade (room tablets & touch)

Next visual review after the Workbench v2 upgrade (`DESIGN 14.18`). Dashboards currently inherit the shared dark/light palette and Phosphor icons while keeping their own touch-friendly density (`apps/dashboard/web/App.vue`). Review live dashboards separately, agree on a touch/room-tablet design philosophy and mockup in `docs/design/dashboards.md`, and then upgrade tiles, controls, and edit mode without affecting the IDE-dense workbench.

**Done when** the agreed dashboard look is implemented, `bun run check` passes, and `node run.mjs dashboards tablet` pass without clipping or touch regressions.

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

MiXion has only been tried on Windows. What needs the graphics card must stay where the card is: model servers are reached by their address, but OmniVoice and starting Seppia expect the same machine as MiXion.

### Users and groups

Today a browser is approved as a device, with a profile. DESIGN 12.4 has prepared for users, and this needs a design of its own before it is built, since it decides who can open a door.

- **Agreed on 2026-12-18:** each person can log in, and each tablet has a user of its own. People use a password, and a short PIN to change the user on a tablet that is approved.
- **A user belongs to groups,** such as Family, Tablets and Guests. A group has permissions, dashboards and apps, and a user has what their groups may do together.
- **Permissions can be given for rooms** and for single objects, and not only for types. They use the same kind of rules as agents do.
- **A device must still be approved first,** so that a stranger on the network cannot try passwords.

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

## Smaller things

**Flows**
- Drawing flows on a phone. A computer needs a proper place to work first, and maybe a tablet
- Flows as nodes in other flows, and several flows open as tabs
- Several flow servers, with a choice of where a flow runs. An ESP32 could be a small one, with the operators in its firmware
- Each flow in a process of its own, with its own key
- Loop detection: stop code that never ends, and find links that go in a circle through devices or several flows. Today, only a loop in one flow is found
- Python function blocks

**Agents**
- Rules that several agents share, and a way to choose them by type or room in Chat. Today there is one choice for everything, and others are written in the Explorer
- A limit on how many conversations work at the same time, for each model server, and on how many requests one question may lead to
- Skills that are linked in a flow, other names for instructions and skills, and skills for a harness on another machine
- An agent that makes whole plugins

**Dashboards**
- Panels that an agent makes, and tiles that it moves in and out of them

**Sound, video and phones**
- Talking through the doorbell
- Nodes for a microphone and a speaker that are connected to a machine, without a browser
- A node that records sound, and recording of audio and video
- Talking with MiXion from an Android phone, and from an Android watch
- Tablets with a kiosk browser: turning the screen off and on by itself, and the sensors of the tablet as objects, perhaps with MQTT
- `follow` for `records`, and a choice of formats and quality for streams (DESIGN 10)
- WebRTC, if measurements show a need

**Plugins**
- A plugin browser: find plugins in a list, and see what they are before they are installed. Implement a plugin registry somehow - maybe on github?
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
| Plugins and function blocks can do anything the flow server can | Administrator only, approval at installation, separate processes later |
| Certificates are a nuisance on a LAN | Several ways to get one (DESIGN 12.6) |
| Wi-Fi stalls over WebSocket | Measure, and add WebRTC if needed |
| One hub is not fast enough | Moving the hub to Rust affects only `packages/hub` and its copy of the core. Clients stay the same |
| Data is lost when a disk fails | One command backs up everything, but somebody must run it |
| History fills the disk | Every rule has a limit in days, and the Recorder reports its size |
| The hub fails and everything stops | Fast restart and automatic reconnect; clustering is not in version 1 |
