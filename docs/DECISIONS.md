# Decisions

What was chosen, with the newest at the end. [DESIGN.md](DESIGN.md) tells how it works. When something is changed, write a new line at the end, and say in the old one that it was changed.

## The main ones

| Topic | Decision |
|---|---|
| Name | MiXion in text, `mixion` in code; packages under `@mixion` |
| Common word for ins, outs, events and calls | port |
| Parents per type | one or more |
| Streams | ordinary ins and outs, no separate section |
| Compatible additions to a type | keep the version number |
| Unknown options in a type definition | ignored with a warning |
| Identity | UID plus random key, approved with a code |
| What is approved | sharing a type, not defining it |
| People | one administrator in version 1; permissions belong to identities, so users can be added |
| Updates | whole value first, then changes, `null` deletes |
| Source goes offline | keep the last value, marked stale; Fallback is a node |
| Long lists | the provider chooses a `map` or a `Collection`; the SDK keeps pages up to date |
| History | requested through the core, stored by the Recorder app or the owner |
| History followed by live data | one SDK call, `follow` |
| Where flows run | in a separate flow server, part of the flow app |
| Setting a linked in by hand | allowed until the link sends a new value, unless the link is exclusive |
| Several links to one in | one value to follow, but any number of events |
| Saving content, such as flows | persistent objects, saved by the hub |
| Links inside one device | its own business; the hub treats all links the same |
| Where a flow runs | chosen by the user; one flow server for now |
| Code written in the editor | needs the permission `code` |
| Files and commands for AI agents | asks each time; saying yes needs the permission `system` |
| Whose permissions an agent has | those of whoever asks it, within its own rules; checked by the hub |
| Using and changing something | two permissions, `control` and `edit` |
| Harnesses made by others | a fixed version in a plugin, configured with their own normal files |
| Operators | MiXion objects, created from offers |
| Editing flows | draft, then deploy |
| Language | Bun and TypeScript |
| Media transport | WebSocket or direct URL |
| Sound | samples of 16 bits with any rate and number of channels; each piece tells its format |
| Video | each picture tells its format; JPEG first, then H.264 |
| Models for speech | objects from any plugin; the one with the highest priority that is ready is used |
| Voices | a sample, its text and settings for each model, which belong to the app Audio |
| Finding the hub | mDNS, or a fixed address |
| Certificates | MiXion's own, with a file to install on each tablet, or from Let's Encrypt for a domain name, with port 80 open |
| Repository | one repository for MiXion; plugins may have their own |
| Settings of plugins | filled in by the administrator in the browser, stored by the Host; secrets are never shown again |
| Plugins | background program, web app and operators in one format, also used by our own apps |

## 2026-12-14

- **A harness made by others runs the agents,** and MiXion gives it models, instructions, skills and tools through what it already supports. Local models come first.
- **Skills and instructions are files** in the data folder. Objects show them, and can edit them. Other folders can be added.
- **An agent may use the harness's own tools** for files and commands, but asks each time unless that is changed for the agent. The permission is `system`.
- **Old conversations are removed** after 30 days, but the time can be changed. One session manager, which is also a node, takes care of it. Recurring conversations are grouped by what started them, and rules can clean up by that, by agent or by model.
- **Pi has a fixed version in its plugin,** is configured with its own normal files, and can extend itself. Each agent has a folder of its own, unless another one is chosen.
- **`detect` finds values for settings,** after the plugin has been approved. A model server has the modes `off`, `auto` and `on`.
- **The other model servers are one plugin,** with a list of servers.
- **A plugin's own controls run in the page itself,** without a sandbox, since an approved plugin can do more than that already. The ports come from the type, and not from the page.

## 2026-12-15

- **A program outside MiXion may only read,** until it is given more. It has a token and no login, must run on the same machine, and asks for a yes in the chat app.
- **Streams are not kept by the hub.** Sound and video skip ahead when somebody is slow. Text and records end for that one only.
- **Questions from one node wait for each other,** each with a conversation of its own.
- **Removed instructions and skills go to a trash folder.** Files in folders that somebody adds can only be read, unless that is allowed for the folder.
- **Sound is 16-bit PCM,** with any number of channels. Opus comes when a network needs it. Sound is not kept.
- **Push to talk,** and English first. Everything must work on a processor alone, and a graphics card is used when it is free.
- **The model for speech with the highest priority that is ready is used.** Parakeet and Pocket run on the processor, and OmniVoice on the graphics card when it has room.
- **Voices belong to the app Audio,** with settings for each model, and nodes choose one of them.
- **The repository is public.** Commits use GitHub's noreply address.

## 2026-12-17

- **Pressing the button to talk also stops the agent's answer.** "Be silent" only stops the voice.
- **Only what a change can affect is tested while working,** everything before each commit, and browser tests for the folders that were changed. [AGENTS.md](../AGENTS.md) has the details.
- **Everything with Claude or GitHub Copilot is for later,** also trying the MCP server with Claude Code. So is voice on an Android phone and watch.
- **The first camera is the doorbell,** through Home Assistant and with JPEG pictures first. Then H.264 comes straight from the cameras, with a connector that reads RTSP itself. The camera in Home Assistant stays. Sound is decoded with FAAD2, which has the licence GPL-2.0.
- **Cameras are off until they are turned on** in the settings, as locks and alarms are.
- **A voice may be without its text,** since only OmniVoice uses it.
- **Samples are cleaned when a voice is made,** and what the models say is not changed, since that would have to wait for all of it.

## 2026-12-18

- **DPDFNet cleans samples of voices** when it is installed, and RNNoise otherwise. [MEASUREMENTS.md](MEASUREMENTS.md) tells why.
- **What is said in one go can be chosen:** each sentence, the first one and then the rest together, or everything.
- **The node Screen plays the sound of a camera** in the page that shows it, so it does not take the speaker that a voice uses.
- **The large stream of the doorbell waits** until the small one is not good enough. Films, Plex and talking through the doorbell are for later.
- **Graphs have several lines.** Sensors are linked straight to the Graph, which asks for the history itself, so no history node is needed.
- **Shared values are objects of their own,** and the latest change counts.
- **An agent makes drafts of all flows, and to deploy is a tool of its own,** which always asks a person and shows what is different. It may write functions and scripts, which a person reads and saves. The person's browser saves the code, so no harness needs the permission `code`.
- **The new look is like VS Code,** as in the [mockup](archive/mockups/workbench.html), with flows in folders. It is a look of our own, and need not be like Home Assistant. Icons are from Phosphor, filled when something is on, and each kind of node has a colour. *(Visual system, density and shared primitives upgraded on 2026-12-20, see DESIGN 14.18.)*
- **Dashboards are pages in MiXion,** and not made for one tablet. Each is a grid or free. They may use what modern browsers can do. Most tiles need no flow, and a dashboard is also a node.
- **MiXion has its own scenes.** What a slider changes counts until a scene is chosen again, and "Save" keeps it.
- **Users and groups are for later.** What was agreed on is in the [plan](PLAN.md).

## 2026-12-19

- **Protection follows from the profile of the person,** and an agent acts on behalf of whoever asks it, unless an administrator has given it permissions of its own. `edit` is a permission of its own. An agent asks before it edits, and some things are closed to all agents.
- **A flow has a mandate from whoever deployed it,** which the hub keeps. Flows from before go on until they are deployed again.
- **MiXion makes its own certificate,** since tablets that are only used at home need no domain name. One file is installed on each.
- **MiXion gets certificates from Let's Encrypt itself, through port 80.**
- **MiXion can be installed as an app** from the browser, without a copy that works offline.
- **A browser that has continued past the warning is told so,** with a link to the page for the certificate. The first real tablet was used without it, and nobody noticed.
- **The microphone and the speaker belong to the browser,** and not to the app Audio. A button on every page talks with an agent, and a conversation goes on if it was used in the last 10 minutes. "New conversation" is beside the answer.
- **Only one voice reads aloud at a time in a browser.** An answer goes on when its conversation is opened in Chat. Reading aloud can be chosen for each agent and each conversation, and only the browser that asked reads the answer.
- **The profile User may create the two nodes for speech,** since it could not talk with an agent without them.
- **Drawing flows on a phone is for later.** A computer must have a proper place to work, and a tablet may get one too.
- **MiXion should work with many models,** so a model need not be measured before it is used. `qwen4-35b-a3b` is good enough to make flows and dashboards.
- **Pocket 100M works well** at home.
- **What is written for users is in `userguides/`,** and is kept short for now.
- **Each document has one purpose,** as [README.md](README.md) tells. The design has one file for each subject, and its sections keep their numbers.
- **MiXion's own certificate is made in Administration,** under System, and is what is used for now. Let's Encrypt and a reverse proxy come later, when there is time to understand them. The command stays for computers without a screen.
- **MiXion runs on the workstation for now,** since it needs the graphics card, and may move to a server with Docker later.
- **The instructions for agents are in [AGENTS.md](../AGENTS.md),** which GitHub Copilot and others read too. CLAUDE.md only refers to it.

## 2026-12-20

- **A group can show a line for each of its devices in its tile,** which is chosen in the group, and is off from the start. The inside of the tile scrolls if there is no room. A lamp that is changed there follows the slider of the group from its own level, and it counts as a change of the scene.
- **A lamp that is off tells the brightness 0.** This is done where the device is handled, and not in dashboards. A slider shows the out, and sets the in. On a dashboard it also turns the lamp on. That 0 turns it off was added when it was built, and has not been asked about.
- **Dashboards have panels,** which hold other tiles, and open and close when their name is pressed. The tiles below move down, and each browser remembers what is open.
- **Workbench v2 look (DESIGN 14.18):** dark-first, VS Code-inspired, IDE-dense, function before looks, as in [workbench-v2.html](mockups/workbench-v2.html) and [look.md](design/look.md). Uses deep graphite/obsidian surfaces, hairline translucent borders, compact `27px` tree rows, sticky `44px` stage headers, structured collapsible map tables, collapsed-by-default RPC call rows, a Host-level `Ctrl+K` Command Palette, and Settings without a wasted 1-item sidebar. Applies coherently across all workbench apps (`home`, `explorer`, `recorder`, `audio`, `chat` and shared chrome); **Dashboards** stay decoupled on density for room tablets and are reviewed separately, and the **flow editor canvas** is untouched for now.
- **Dashboards have a look of their own,** made for a finger and for reading across a room, as in [dashboards.html](mockups/dashboards.html). The name of a lamp turns it on, without a switch. The side bar is only there while a dashboard is changed, and a button hides the apps too, with a green dot for the connection. A camera fills its tile, and a press shows the whole picture. While a dashboard is changed, every tile has its buttons, and not only a chosen one. The yellow should be possible to choose later.

## 2026-12-22

The terms, with definitions and drawings in [OVERVIEW.md](OVERVIEW.md). [REFACTORING.md](REFACTORING.md) tells what is built.

- **The UI, the documents and the code use the same term, without aliases,** since the users are technical. A term in the code that is wrong or unclear is changed in the code too. A session is a session, and never a "conversation".
- **State, event and stream** are the three behaviours, and the content is always a value. Ports are inputs and outputs, and the code keeps `ins` and `outs`. There is no event input: a state input keeps the value of an event.
- **State and status are two things.** State is all the values that an object holds. Status is one output with the operational condition, and is called `status` in all types.
- **There are only nodes and node types.** The word "operator" is not used, since it only told which program runs an object. Functions and scripts both stay, and "New function" and "New script" become node types in the palette. Plugins should be able to add other languages.
- **Object UI** is what a plugin makes for a type: an object view, and later a property editor. The Host serves one shared code editor.
- **A control is one element on the screen.** The permission `control` becomes `use`.
- **An approved program or browser is a client,** and a device is a physical device. `Devices@1` becomes `Clients@1`.
- **`OutsideAgent` becomes `McpClient`,** and the input `tools` of agents and MCP clients becomes `accessRules`.
- **Each kind of port has a shape and a colour** in the flow editor. While a link is drawn, compatible inputs take the colour of the output.
- **The type of a port is in its popup, and the node shows the value.** Values that change fast and values that are large must be available when they are needed, but must not burden the connection when many ports are shown.
- **The look of a link does not depend on its value,** since a boolean is only one special case of a value.
- **Call outputs come later,** and need a design first.
- **An agent is configuration, a session is a log, and a harness does the work.** All three are objects. The terms "agent definition" and "agent instance" are not used, and the types `Agent` and `Session` keep their names.
- **A session has no calls and no status.** They move to the harness, which is an object that is instantiated for one session. The session manager owns the sessions, and a harness adds entries through it. All harness types use one type of session.
- **The entries of a session are JSON with an open schema,** which the harness or its wrapper interprets, so that it can be extended later.
- **A change of an agent applies from the next turn** in all its sessions. A session keeps no copy of the model and the instructions.
- **Access rules are for whole objects, and one rule decides for each object.** Rules for single ports, and a tool of its own for each call that a rule names, were agreed on first and then left out for now, since they made the rules hard to read. The four general tools reach every object that the rules allow.
- **The hub keeps the description that it has for a type and version,** while a client that may share the type is connected. A corrected description needs no new version of the type, since access rules, permissions and `extends` can name a version.
- **A harness needs a person for an approval request or a question.** A person sends a message, and a turn is the work from the message until the answer.
- **When something is wrong, the status is `error`,** and the output `error` has the text. A flow has the map `errors` instead, since several nodes can have an error at once.
- **Every type, object and port has a description.**
- **"Audio" is used and not "sound",** and one value of an audio or video stream is a frame.
- **The kind of a model is always named:** language model, speech-to-text model, text-to-speech model and noise suppression model. The input `model` of an agent becomes `languageModel`. A model provider can serve models of any kind.
- **The events of Speech to text are `speechStarted` and `transcribed`,** and the node `Screen` becomes `VideoPlayer`.
- **`VideoSource@1` is added now,** as the parent type of all cameras. The approvals are converted, so Home Assistant need not be approved again.
- **terms.html becomes the page "How MiXion fits together",** which the guide and the design begin with.
- **The types keep version 1 when their ports are renamed,** since all stored data is converted at once and nobody else has made plugins yet.
- **`SpeechModel@1` becomes `AudioModel@1`,** the parent type of the models for speech and of noise suppression models. The class `Session` in `packages/core` keeps its name.
- **The refactoring includes all tests and documents,** in the order of [REFACTORING.md](REFACTORING.md).

**Agents, sessions and harnesses (2026-12-22),** which is step 5 of the refactoring:

- **A session is a reference to a file with JSONL,** which can have any size, and nothing in it is cut. This was the idea of the user, instead of limits on the entries. The hub does not store the entries. The session manager writes the file, and a harness on the same machine reads it.
- **A harness that the session manager has created is removed after 30 minutes without use.**
- **A session stays when its harness node is removed from a flow.** It has the flag `keep`, and can have a time of its own in `keepDays`.
- **The old sessions are not converted.** Agents, voices, flows and approvals are.
- **The tag `tools` tells that a harness type can use tools.** All reserved tags are described in DESIGN 4.6.
- **A message shows who sent it, and a reply who gave it,** for everybody who may read the session.

**Call outputs,** agreed before step 6 of the refactoring:

- **A call output is called `callers` in the code,** next to `ins`, `outs`, `events` and `calls`. The interface `Caller` of the SDK became `CallCause`, so that "caller" does not get two meanings.
- **The type of the callee defines how long a call may take,** and not the caller, since only the callee knows how long its work takes. The limit then also applies to events, programs and agents. A caller can give up earlier.
- **A value with a default can be added to the result of a call without a new version,** as an argument can. The caller gets the default if an older program does not return the value.
- **`ask` of `AskAgent` returns the answer,** and the event `answered` stays, since an event that is linked to `ask` gets no result.
- **`ai.Tool` keeps the event `used`,** which can start any number of things, and gets the call output `run`, which fetches the answer. The call `answer` and the event `finished` are removed, with version 2 of `ai.Tool` and `Tool`.
- **Scripts get call outputs, and results for their calls,** with simple fields in the present editor.
- **How values are transported is discussed after step 6,** since call outputs do not change it.

### The terms before and after

What was written before 2026-12-22 has the earlier terms, also in `archive/`. `bun run check:terms` finds the earlier terms where they are not used any more.

| Before | Now |
|---|---|
| device, for a program or a browser that is connected | client |
| `Devices@1`, `hub/devices` | `Clients@1`, `hub/clients` |
| the permission `control` | `use` |
| operator, function block | node type, or node for one that is in a flow |
| `operators`, `defineOperator`, the folder `operators/` | `nodeTypes`, `defineNodeType`, `node-types/` |
| `kinds` of `Flows@1` | `nodeTypes` |
| outside agent, `OutsideAgent@1` | MCP client, `McpClient@1` |
| the input `tools` of an agent or an MCP client | `accessRules` |
| the input `model` of an agent | `languageModel` |
| conversation, chat | session |
| model server | model provider |
| "Ask an agent", "Tool for agents" | `AskAgent`, `Tool` |
| in, out, in texts | input, output. The code keeps `ins` and `outs` |
| the output `state`, for how an object works | `status` |
| the output `problem`, and `problems` of a flow | `error`, and `errors` of a flow |
| the status values `failed` and `problem` | `error` |
| old value | stale |
| sound | audio |
| piece of a stream | frame |
| `SpeechModel@1`, `SoundCleaner@1` | `AudioModel@1`, `NoiseSuppressionModel@1` |
| models for speech | audio models |
| the events `began` and `heard` of Speech to text | `speechStarted` and `transcribed` |
| Screen, `video.Screen@1` | Video player, `video.VideoPlayer@1` |
| `Session@1`, for what works with an agent | `Harness@1` for the work, and `Session@1` for the log |
| `basic.Session@1`, `pi.Session@1` | `basic.Harness@1`, `pi.Harness@1` |
| the input `harness` of an agent, with the id of a program | `harnessType`, with the name of a type |
| the output `messages` of a session | the event `entry` and its history |
| the output `uses` of a session, and of `McpClient@1` | entries with `toolCall` and `toolResult`, and `toolCalls` |
| the event `piece` | `part` |
| question, for what a person writes to an agent | message, and turn for the work that follows. `AskAgent` still has questions |
