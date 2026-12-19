# MiXion – proposals for what comes next

Written on 2026-12-18 for steps 11B to 11D in [PLAN.md](PLAN.md), and changed the same day after the first answers. All of it has been agreed on, except section 6, which is for later, and section 9 from 2026-12-19, which has been agreed on too. When a part is built, it moves to [DESIGN.md](DESIGN.md), and in the end this file is deleted.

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

## 2. Shared values

Built on 2026-12-18, and described in DESIGN 11.9. One thing is not as it was proposed here: "the last one counts, as for a lamp" was wrong, since a lamp refuses a link from a second flow. A shared value takes links from any number of flows, and the latest change counts.

## 3. Flows that an agent makes (11B)

Built on 2026-12-18, and described in DESIGN 11.10. Two things are not as they were proposed here:

- **The person's browser saves the code,** and not the agent. Otherwise every harness would need the permission `code`, which is nearly as much as `admin`.
- **To deploy, the agent gives the draft that was shown,** and not a version number. The flow server compares it with the draft that is there.

**Left: measuring.** `bun scripts/flow-models` gives a model 21 sentences that begin with "Help me make a …" or "Help me change …", through Pi and with the same tools as in Chat. A check then tries what the result does in a pretended home, where a day passes in a moment. One sentence asks for something that the home does not have. This tells which models are good enough, and if a change in the texts helps. 

**Measured on 2026-12-19** with `qwen4-35b-a3b` on Seppia, three times each: 61 of 63 flows were right, in about 4 seconds each. This is good enough. Two mistakes told something about MiXion. A Delay after a button only works the first time, since the same value again is no change. And a script that only looks at the time when a value changes never notices that time has passed. The skill now tells about both, and the node Delay about the first. After that, 62 of 63 were right, which alone could be chance, but the flow with the button was right in 3 of 3, and in 2 of 4 before.

## 4. The new look (11C)

### The frame

Built on 2026-12-18, and described in DESIGN 14.2. The microphone and the speaker come to Settings with the dashboards.

Each app still has a page of its own, and gets its side bar from `packages/ui`, so all look and work the same. Apps in plugins can use it too, and those that do not still work. On a phone, the icons are at the bottom, and the side bar slides in.

**Settings are for this browser:** light, dark or as the machine has it, what to begin with, and its microphone and speaker. **Administration is for everybody:** users, groups, devices, plugins and the system.

### A look of its own

- **Icons from [Phosphor](https://phosphoricons.com),** about 1,500, with the licence MIT. Each has an outline and a filled version, so **an icon is an outline when something is off, and filled when it is on.** Material Design Icons has more icons, but not all of them in both versions, and looks like Home Assistant.
- **Each kind of node has a colour:** devices, time, logic, AI, show, shared values and own code. It is the same in the list, in flows and on dashboards. The colour is never alone, since the icon and the name say the same.
- **A type gets the field `icon`,** such as `"icon": "timer"`. Those that extend it have the same, unless they say something else. Without one, a node has an icon for its kind. This is a small addition to DESIGN 4.1.
- Functions and scripts choose theirs in the editor, with a search. The Host has the icons as files, so nothing is fetched from the internet.

### Flows

- **A flow has the name of its folder,** such as `Light/Hall`, in a new in `folder` of `Flow@1`. Folders can be inside others.
- **The size of a node** is saved in the flow, beside its place.

## 5. Dashboards (11D)

### Where a tile gets its data

Asked: do dashboards link to flows, or is a dashboard a node that flows can use? **both, and most tiles need no flow at all.**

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

**an object "Scenes"** for a group of lamps, such as "Light in the kitchen":

- It knows which lamps belong to it, and what each of them does in each scene.
- Its ins are `scene`, `brightness` and `colorTemperature`. They are for the whole group: at 50 %, each lamp has half of what the scene says.
- **A new scene is made from how the lamps are now.** Set them as you like, and press "Save as a scene".
- It is an ordinary object, so a flow, a button on the wall or an agent can choose the scene "Evening".
- **It is made for any ins, and not only lamps.** A scene can then also lower a blind or the heating. The sliders only change the lamps.

### A browser with sound

The microphone and the speaker of a browser are an object today, but only while the app Audio is open. They move to the frame, so that they are there on every page, also on a dashboard in full screen. It is turned on once for each browser, in Settings, and has a name such as "Tablet in the kitchen".

A browser only gives its microphone to a page with a certificate that it trusts (DESIGN 12.6). The same is true for decoding H.264, so a camera on a tablet has only JPEG pictures without it. **A certificate is therefore needed before dashboards on tablets can talk.**

## 6. Users and groups, later

Today a browser is approved as a device, and has permissions for types of objects. DESIGN 12.4 has prepared for users: permissions belong to an identity, and a user is another kind of it.

- **A user has a name and a way to log in,** and belongs to groups, such as Family, Tablets and Guests.
- **A group has permissions, dashboards and apps.** A user has what their groups may do together.
- **Permissions can be given for rooms** and for single objects, and not only for types: light in the living room, but no locks. They use the same kind of rules as agents do (14.7).
- **A tablet stays logged in,** with a user of its own such as "Tablets". Somebody else can log in on it for a while.
- **A device must still be approved first,** so that a stranger on the network cannot try passwords.

This is the part that needs most care, since it decides who can open a door. It gets a design of its own before it is built.

## 7. The order

1. **Shared values.** Built
2. **Flows that an agent makes** (11B). Built, except measuring
3. **The look** (11C): the frame and the tree, icons and colours, the size of nodes, then the other apps
4. **Dashboards** (11D): tiles for devices, the grid and free, the ports for flows, scenes, graph and camera, then the certificate and sound

Users and groups are for later. Until then, dashboards work on browsers that are approved as today, and a tablet should not hang where guests can reach it.

## 8. What was answered on 2026-12-18

1. Shared values as proposed.
2. Phosphor icons, and a colour for each kind of node.
3. A scene does not remember what a slider changes. It counts until a scene is chosen again, and "Save" keeps it.
4. MiXion has its own scenes.
5. Users and groups come later.
6. Each person can log in, and each tablet has a user of its own.
7. A password, and a short PIN for changing the user on a tablet that is approved.
8. There is a domain name, so tablets need no certificate installed.
9. The tablets are new enough. Dashboards may use what modern browsers can do.

## 9. An agent acts for whoever asks it

Wanted since 2026-12-19: what is protected follows from the person's profile, and an agent acts on behalf of whoever asked, unless something else has been decided for it. A general user can ask an agent to use a dashboard, but not to change it. An administrator or a developer can have an agent do both.

**How it is today.** An agent acts with the permissions of its harness, which for Pi is everything, and within the agent's own rules. Who asked only counts for files, commands and saving code. Somebody who may only use Chat can therefore have an agent do what they may not do themselves. Objects with the tag `system`, such as dashboards, are closed to all agents, whoever asks.

**Proposed:**

1. **What an agent may do is what all of these permit:** the person who asks, the rules of the agent, and the harness. Each question has its own asker, also when two people write in the same conversation. If somebody loses a permission, it counts at once.
2. **The hub checks it,** and not only the harness. When somebody asks, the harness may act for that person, and only while it answers. It can never act for somebody who has not asked it.
3. **To use and to edit are two permissions.** Today, `control` is both. The new permission `edit` is for changing what something is: the tiles of a dashboard, the nodes of a flow, the members of a group. A type marks which of its ins and calls need it. To press a button on a dashboard is still `control`.
4. **Profiles are named sets of permissions.** They can be given to a browser when it is approved, and to a user when users come (section 6):

   | Profile | May |
   |---|---|
   | User | see and use things, and ask agents |
   | Developer | also edit and create: dashboards, flows, groups, functions |
   | Administrator | also approve devices and plugins, and decide permissions |

5. **It can be decided differently for an agent,** by an administrator: it then acts with a profile of its own, whoever asks.
6. **In a flow nobody asks.** The agent acts for the one who deployed the flow, which already counts for its links.
7. **Some things no agent may do, whoever asks:** answer its own requests, change agents and their rules, and approve devices, plugins or permissions. A text from a device can fool a model, and the person would not notice.
8. **An agent asks before it edits,** as it does before it deploys a flow. A person can say "always in this conversation", except for a deploy.

**What it gives dashboards.** `Dashboard@1` loses the tag `system`, and its content needs `edit`. No maker object is needed. Each dashboard can then have a type of its own, such as `Dashboard@1`, `dashboard.Office@1`, and be a node in flows. Flows and groups with scenes follow in the same way.

**What exists already goes on working.** Browsers that may control something also get `edit` for it, until somebody gives them another profile.

**Agreed on 2026-12-19,** all of it. The details are in DESIGN 12.3, 12.4, 13.2 and 14.7. Points 1 to 4, 7 and 8 are built.

**Points 5 and 6 are not built.** Point 6 says that the one who deployed a flow already counts for its links, which was wrong: they belong to the flow server. What is missing is something that lasts. A pass ends when the flow server restarts, but a flow must go on.

**Proposed for both:** the hub keeps a lasting pass, called a mandate. Whoever deploys a flow gives the flow server one for that flow, and it is replaced at the next deploy and removed with the flow. An administrator can give an agent one in the same way, with a profile. The permissions are still looked up each time, so a flow loses what its deployer loses. Administration shows all mandates, and can end them.

**The order:** the permission `edit` and acting for somebody, then dashboards as nodes, and then an agent that makes dashboards. Logging in as a user stays in section 6.
