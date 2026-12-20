# MiXion design

What MiXion is, and how it works. This file has the overview and the vocabulary. The rest is in `design/`, one file for each subject. [DECISIONS.md](DECISIONS.md) tells what was chosen and when, and [PLAN.md](PLAN.md) what is not built.

**The sections keep their numbers,** also when they are moved, since the code and the other documents refer to them, such as "DESIGN 12.6". A new section gets a number that has not been used.

| Section | Subject | File |
|---|---|---|
| 1 to 3 | purpose, parts, vocabulary | below |
| 4, 5 | how a type is written, inheritance, versions, value types, what may be linked to what | [types.md](design/types.md) |
| 6 | values and changes, stale values, long lists, history, the Recorder | [values.md](design/values.md) |
| 7, 8, 9 | objects, offers, persistent objects, the API of the SDK, links | [objects.md](design/objects.md) |
| 10 | streams of text, records, sound and video | [streams.md](design/streams.md) |
| 11.1 to 11.6, 11.9, 11.10 | flows, operators, shared values, flows that an agent makes | [flows.md](design/flows.md) |
| 11.7, 11.8 | controls on nodes, and how a plugin shows its own nodes | [controls.md](design/controls.md) |
| 12.1 to 12.5 | identities, approval, permissions, profiles, users, the internet gateway | [permissions.md](design/permissions.md) |
| 12.6 | certificates | [certificates.md](design/certificates.md) |
| 13 | ports, messages between programs, errors, the hub as an object, backup | [network.md](design/network.md) |
| 14.1 to 14.3 | plugins, the Host, the page around all apps, settings | [host.md](design/host.md) |
| 14.4, 14.5, 14.15 | Energinet, Home Assistant, cameras | [connectors.md](design/connectors.md) |
| 14.6, 14.8 | Seppia and other model servers | [models.md](design/models.md) |
| 14.7, 14.9, 14.10 | agents, conversations, Pi, agents outside MiXion | [agents.md](design/agents.md) |
| 14.11 to 14.14 | microphones, speakers, voices, models for speech | [voice.md](design/voice.md) |
| 14.16, 14.17 | dashboards, groups and scenes | [dashboards.md](design/dashboards.md) |
| 14.18 | the look, workbench tokens, density and shared UI primitives | [look.md](design/look.md) |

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
