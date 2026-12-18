# MiXion – proposals for what comes next

Written on 2026-12-18 for steps 11B, 11C and 11D in [PLAN.md](PLAN.md). Nothing here is built, except what is said to be. When a part has been agreed on, it moves to [DESIGN.md](DESIGN.md), and in the end this file is deleted.

**See it first:** open [mockups/workbench.html](mockups/workbench.html) in a browser. It shows the flow editor, an agent that asks before it deploys, and a dashboard for a tablet. Nothing in it is real.

**Agreed on 2026-12-18:**
- An agent makes drafts. To deploy is a tool of its own.
- When a node is missing, it may write functions and scripts, which a person reads and saves. Whole plugins come later.
- People ask for it in Chat first, and in the flow editor later.
- The new user interface looks like VS Code, with a side bar to the left that can be hidden and made wider. Administration and settings are at the bottom.
- Nodes and functions get icons, and ports get descriptions.
- Dashboards, with an editor of their own, are a separate step. They are also for tablets in the rooms.

**Built on 2026-12-18:** all built-in nodes say what each port is for. It is shown when the mouse is over a port in a flow, and can be written for functions and scripts. An agent needs the same texts to choose the right node.

## 1. Flows that an agent makes (11B)

### The tools

| Tool | What it does | Asks a person |
|---|---|---|
| `flow_nodes` | finds kinds of nodes by words, with their descriptions and ports | no |
| `flow_read` | lists the flows, or reads one: its nodes, links, problems, and what is not deployed yet | no |
| `flow_draft` | makes a new flow, or changes the draft of one. It answers with the problems that the draft has | no, since a draft does nothing |
| `flow_code` | saves a function or a script | always, with the code. The answer needs the permission `code` |
| `flow_deploy` | deploys the draft | always, with a list of what is different |

- **Each agent has a new in `flows`:** `off`, `read` or `draft`. It is `off` from the start, so that nothing changes for the agents that are there. With `draft`, it has all five tools.
- **"Always in this conversation" is not offered** for deploying and code, as it is for other requests.
- **Checked by our code, and not by the model:** the agent can only use devices that its rules let it read, and only link to those that they let it change. A flow could otherwise open a lock that the agent itself may not touch. What people have put into the flow stays as it is.
- **What somebody says yes to is what is deployed.** If the draft has been changed since the question was asked, it fails, and the agent must ask again. This needs an addition to `Flow@1`: `deploy` can be given the version of the draft.
- **People and agents change the same draft.** If somebody has changed it since the agent read it, the change fails, and the agent reads it again. The list of differences has everything, also what a person did.
- **The agent does not place nodes.** Our code does, from left to right, as the links go.
- **Agents still cannot use the flow server as an object** (DESIGN 14.7). These tools are the only way.
- They are for agents inside MiXion first. Programs outside it (14.10) come later.

### What the model is told

Small local models need good examples more than long rules. A skill, "Make a flow", has four or five complete ones: a lamp that follows a sensor, a timer, a message, a question to an agent.

**It is measured.** About 20 sentences, such as "turn on the hall lamp for two minutes when somebody walks by at night", each with a check of what the flow does in a pretended home. This tells which models are good enough, and if a change in the texts helps.

**A clock is missing.** No built-in node knows what time it is, so "at night" needs a script today. A node "Time of day", and later sunrise and sunset, would make many flows simpler, for people too.

### Order

1. Read: `flow_nodes` and `flow_read`
2. Drafts, with checks and placing
3. Deploying, with the list of differences in Chat
4. Functions and scripts
5. Measuring with a real model

## 2. The new look (11C)

### The frame

- **Far left, a narrow bar with an icon for each app.** Administration and Settings are at the bottom of it. It replaces the bar at the top.
- **Beside it, the side bar of the app that is open:** flows and nodes in Flows, conversations and agents in Chat, devices in the Explorer. Drag its edge to make it wider. Press the icon of the open app, or Ctrl+B, to hide it.
- **The settings of a node, to the right, can be hidden in the same way.**
- **At the bottom, a thin line** with the connection, how many flows run, and what waits for somebody.
- **On a phone,** the bar with icons is at the bottom, and the side bar slides in.
- **Settings are for this browser:** light, dark or as the machine has it, what to begin with, and if it is a screen in a room. **Administration is for everybody:** devices, plugins and the system.

**How it is made:** each app still has a page of its own, and gets its side bar from `packages/ui`, so all look and work the same. Apps in plugins can use it too, and those that do not still work. The other way, where the frame draws the side bar for all apps, would need a new agreement between the frame and each app, and gives nothing that one can see.

### Icons

- **A type gets the field `icon`,** such as `"icon": "timer"`. Those that extend it have the same, unless they say something else. Without one, a node has the icon of its plugin.
- **The names are those of [Material Design Icons](https://pictogrammers.com/library/mdi/),** more than 7,000 of them, with the licence Apache 2.0. Home Assistant uses the same, so its devices can have the icons that they have there.
- The Host has the icons as files, and a page only gets those that it shows. Nothing is fetched from the internet.
- Functions and scripts choose theirs in the editor, with a search.

This is a small addition to the format of types (DESIGN 4.1).

### Order

1. The frame, with the side bar in Flows and Chat
2. Icons
3. The other apps, Settings, and the phone
4. The agent in the flow editor

## 3. Dashboards and screens in rooms (11D)

### What it consists of

| Type | What it is |
|---|---|
| `Dashboard@1` | one page with tiles, saved by the hub as flows are |
| `RoomScreen@1` | a tablet on the wall. It is shared by the browser on it, and its in `dashboard` decides what it shows |

- **Tiles are in a grid,** and are dragged to their place. Each has a width, a height, a name and an icon.
- **A tile shows** a device, one value, a graph, a camera, a button that does something in a flow, a button to talk, or a text. What plugins have made for their nodes (DESIGN 11.8) can be used too.
- **Change it while it is in use.** A button switches between using and editing, and tablets show a change when it is saved.
- **A screen in a room is an object, so flows can use it.** When somebody rings, a flow shows the front door on the tablet in the kitchen, and goes back after a minute. At night, it makes the screen dark.
- **On a tablet there is nothing but the dashboard:** no bars, and the screen stays on. After a while without touch, it goes back to its first page.

### What a tablet may do

A tablet in a hall can be touched by everybody. Permissions are given for types today (DESIGN 12.3), so a tablet that may control lamps can control all of them, also those that are not on its dashboard.

**Suggestion:** a tablet gets only the objects on its dashboard. This is a new kind of permission, for single objects, and must be designed with care. Until then, a tablet is approved for the types that it needs, such as lamps but not locks.

### Order

1. `Dashboard@1`, with devices, values and buttons, and editing
2. Graph, camera and the button to talk
3. Screens in rooms, and flows that use them
4. Permissions for single objects
5. Dashboards that an agent makes, in the same way as flows

## 4. Questions

Answer by number. Each has a suggestion.

**Flows that an agent makes**

1. **Deploying always asks a person, with a list of what is different.** Or should it be possible to let an agent deploy without asking? Suggestion: always ask.
2. **May an agent change flows that people have made,** or only its own? Suggestion: all of them, since a draft does nothing until somebody says yes.
3. **Should a node "Time of day" be built first?** Suggestion: yes.

**The look**

4. **Is the frame in the mockup right?** Say what should be different. Suggestion: as it is.
5. **Material Design Icons?** Suggestion: yes, because of Home Assistant.
6. **Several flows open at once, as tabs?** Suggestion: not now, since the list in the side bar is one press away.

**Dashboards**

7. **A grid,** or tiles that can be put anywhere? Suggestion: a grid, since the same dashboard then also fits a phone.
8. **Which tablets are there,** and how many? An old Android or iPad decides what a page can do. It also needs a certificate that it trusts, for the microphone (DESIGN 12.6).
9. **What should be on the first one?** Three to five things are enough to begin with.
10. **May a tablet only use what is on its dashboard?** Suggestion: yes, as in section 3.
