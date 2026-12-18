# MiXion – proposals for what comes next

Written on 2026-12-18 for steps 11B to 11E in [PLAN.md](PLAN.md), and changed the same day after the first answers. Nothing here is built, except what is said to be. When a part has been agreed on, it moves to [DESIGN.md](DESIGN.md), and in the end this file is deleted.

**See it first:** open [mockups/workbench.html](mockups/workbench.html) in a browser. Nothing in it is real. Try to:
- drag a tile on the dashboard, and see the others make room before you let go
- change the size of a tile, or of a node in a flow, by its corner
- choose between Grid and Free
- select the tile "Good night", and see where it gets its data
- drag a flow into another folder

## 1. What is agreed

**Flows that an agent makes**
- People write what they want, such as "Help me make a flow that …" or "Help me make a function node that …". They do so in Chat first, and in the flow editor later.
- An agent makes drafts, of all flows, also those that people have made. To deploy is a tool of its own, which always asks a person and shows what is different.
- When a node is missing, it may write functions and scripts, which a person reads and saves. Whole plugins come later.

**The look**
- The frame is as in the mockup: icons to the far left, a side bar that can be hidden and made wider, and administration and settings at the bottom.
- The list of flows is a tree, with folders that people make as they like.
- Nodes in flows can be made larger.
- MiXion has a look of its own, and does not need to look like Home Assistant.
- No tabs for now. Several flows can be open in several tabs of the browser.
- Later, plugins can change more of how their nodes look.

**Dashboards**
- A dashboard is a page in MiXion, and not made for one tablet. It must fit tablets of several sizes, and phones.
- The layout is a choice for each dashboard: a grid, or free.
- While something is dragged, the page shows how it will look.
- What somebody may do is decided by the user who is logged in, and the groups of that user.
- A browser can be a microphone and a speaker that others use.
- The first dashboard has scenes for light, with brightness and colour temperature, temperature and humidity, and a button to talk with an agent.

**Built on 2026-12-18:** the descriptions of all ports, and the node **Time of day**, which is on between two times.

## 2. Shared values: a state that all flows can use

Asked: how can flows share states? Perhaps with nodes for a global state?

**Proposal: a shared value is an object of its own,** such as "Somebody is home" or "House mode". It has a name and a kind: on or off, a number, a text, a colour, or one of some choices.

- **One node in any number of flows.** Its in `value` sets it, and its out `value` follows it. There is no need for one node to write and another to read.
- **Everything else can use it too,** since it is an ordinary object: dashboards, agents, the Explorer and the Recorder. The rules and permissions are the same as for a lamp.
- **It is saved,** so it is the same after a restart.
- **If several flows set it, the last one counts,** as for a lamp.
- A new one is made in the list of nodes, or by an agent in a draft.

To link directly to a node inside another flow is not proposed. The other flow could then not be changed without breaking this one, and nobody could see why.

## 3. Flows that an agent makes (11B)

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
- **Before a function is saved, it can be tried** with some values, so that a person sees what it gives.
- **Agents still cannot use the flow server as an object** (DESIGN 14.7). These tools are the only way.
- They are for agents inside MiXion first. Programs outside it (14.10) come later.

**What the model is told:** small local models need good examples more than long rules. A skill, "Make a flow", has four or five complete ones.

**It is measured.** About 20 sentences that begin with "Help me make a …", each with a check of what the result does in a pretended home. This tells which models are good enough, and if a change in the texts helps.

## 4. The new look (11C)

### The frame

Each app still has a page of its own, and gets its side bar from `packages/ui`, so all look and work the same. Apps in plugins can use it too, and those that do not still work. On a phone, the icons are at the bottom, and the side bar slides in.

**Settings are for this browser:** light, dark or as the machine has it, what to begin with, and its microphone and speaker. **Administration is for everybody:** users, groups, devices, plugins and the system.

### A look of its own

- **Icons from [Phosphor](https://phosphoricons.com),** about 1,500, with the licence MIT. Each has an outline and a filled version, so **an icon is an outline when something is off, and filled when it is on.** Material Design Icons has more icons, but not all of them in both versions, and looks like Home Assistant.
- **Each kind of node has a colour:** devices, time, logic, AI, show, shared values and own code. It is the same in the list, in flows and on dashboards. The colour is never alone, since the icon and the name say the same.
- **A type gets the field `icon`,** such as `"icon": "timer"`. Those that extend it have the same, unless they say something else. Without one, a node has the icon of its plugin. This is a small addition to DESIGN 4.1.
- Functions and scripts choose theirs in the editor, with a search. The Host has the icons as files, so nothing is fetched from the internet.

### Flows

- **A flow has the name of its folder,** such as `Light/Hall`, in a new in `folder` of `Flow@1`. Folders can be inside others.
- **The size of a node** is saved in the flow, beside its place.

## 5. Dashboards (11D)

### Where a tile gets its data

Asked: do dashboards link to flows, or is a dashboard a node that flows can use? **Proposal: both, and most tiles need no flow at all.**

| A tile shows | How | Example |
|---|---|---|
| a device, or any other object | chosen in a list. The tile shows it and sets it directly | a lamp, a thermometer, a camera |
| a shared value | in the same way | House mode |
| what a flow decides | **the tile becomes a port of the dashboard, and the dashboard is a node in Flows** | the button "Good night" is an event, and the text "Message" is an in |

The last one works as functions do today: each dashboard has a type of its own, and its ports are made from its tiles. The editor for the dashboard makes them, and nobody has to write anything.

**What a plugin has made for its nodes** (DESIGN 11.8), such as Graph and Screen, is used on dashboards too. A tile can have a Graph of its own, without a flow.

### Layout

- **Grid:** tiles have a width and a height, and make room for each other. On a narrow page there are fewer columns.
- **Free:** tiles are anywhere, with any size, also on a picture such as a plan of the house. On a phone they become a grid, in the order from top to bottom, since a free layout cannot fit a small page.

### Scenes

Asked: a button for each scene, with brightness and colour temperature within it.

**Proposal: an object "Scenes"** for a group of lamps, such as "Light in the kitchen":

- It knows which lamps belong to it, and what each of them does in each scene.
- Its ins are `scene`, `brightness` and `colorTemperature`. They are for the whole group: at 50 %, each lamp has half of what the scene says.
- **A new scene is made from how the lamps are now.** Set them as you like, and press "Save as a scene".
- It is an ordinary object, so a flow, a button on the wall or an agent can choose the scene "Evening".
- **It is made for any ins, and not only lamps.** A scene can then also lower a blind or the heating. The sliders only change the lamps.

### A browser with sound

The microphone and the speaker of a browser are an object today, but only while the app Audio is open. They move to the frame, so that they are there on every page, also on a dashboard in full screen. It is turned on once for each browser, in Settings, and has a name such as "Tablet in the kitchen".

A browser only gives its microphone to a page with a certificate that it trusts (DESIGN 12.6). The same is true for decoding H.264, so a camera on a tablet has only JPEG pictures without it. **A certificate is therefore needed before dashboards on tablets can talk.**

## 6. Users and groups (11E)

Today a browser is approved as a device, and has permissions for types of objects. DESIGN 12.4 has prepared for users: permissions belong to an identity, and a user is another kind of it.

- **A user has a name and a way to log in,** and belongs to groups, such as Family, Tablets and Guests.
- **A group has permissions, dashboards and apps.** A user has what their groups may do together.
- **Permissions can be given for rooms** and for single objects, and not only for types: light in the living room, but no locks. They use the same kind of rules as agents do (14.7).
- **A tablet stays logged in,** with a user of its own such as "Tablets". Somebody else can log in on it for a while.
- **A device must still be approved first,** so that a stranger on the network cannot try passwords.

This is the part that needs most care, since it decides who can open a door. It gets a design of its own before it is built.

## 7. Suggested order

1. **Shared values,** which flows, agents and dashboards all need
2. **Flows that an agent makes** (11B): read, drafts, deploying, code, measuring
3. **The look** (11C): the frame and the tree, icons and colours, the size of nodes, then the other apps
4. **Dashboards** (11D): tiles for devices, the grid and free, the ports for flows, scenes, graph and camera, then sound
5. **Users and groups** (11E), and the certificate

Until 5 is done, dashboards work on browsers that are approved as today.

## 8. Questions

Answer by number. Each has a suggestion.

**Needed first**

1. **Shared values as in section 2?** Suggestion: yes.

**The look**

2. **Phosphor icons, and a colour for each kind, as in the mockup?** Suggestion: yes.

**Dashboards**

3. **When somebody moves a slider in a scene, should the scene remember it?** Suggestion: no, it counts until a scene is chosen again, and "Save" keeps it.
4. **Should MiXion have its own scenes, or show those in Home Assistant?** Suggestion: its own, which can have lamps from everywhere.
5. **When should users and groups come?** Suggestion: after the first dashboards, but before a tablet hangs where guests can reach it.

**Users and tablets**

6. **Does each person log in, or is it enough that each tablet has a user?** Suggestion: both can be done. The tablet stays logged in as "Tablets", and people log in on their own phones.
7. **How does somebody log in?** Suggestion: a password, and a short PIN for changing the user on a tablet that is approved.
8. **Is there a domain name that could be used,** such as `home.example.com`? Then tablets need no certificate installed. Without one, MiXion can make its own certificate, which must be installed once on each tablet and phone. Do not write the name here, since this file is public.
9. **Do the tablets show the mockup as it should be?** An old one may have an old browser, which decides what a dashboard can do. The easiest test is to open the mockup on each of them.
