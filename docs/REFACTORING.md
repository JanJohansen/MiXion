# The refactoring of terms, sessions and calls

This document tells how the terms and the model that were agreed on 2026-12-22 are carried out in the code, the stored data, the tests and the documents. [terms.html](mockups/terms.html) has the terms, and [DECISIONS.md](DECISIONS.md) has what was chosen. When a step is finished, it is marked here. When all steps are finished, this file moves to `archive/`.

**Status:** agreed on 2026-12-22. Steps 0 to 6 are finished. The stored data of the user was converted after step 2, and again after step 5. Step 6 needs no conversion.

## Rules for every step

1. **The work is done on `main`,** and the user has stopped MiXion meanwhile. MiXion must not be started with the real data folder before a step is finished, since a half renamed system would not understand the stored data.
2. **A step is finished when its code, tests and documents are.** Only then is MiXion started again, after the stored data has been converted if the step needs it.
3. **Every commit passes `bun run check`.** All browser tests in [scripts/agentScripts](../scripts/agentScripts/README.md) pass before a step is finished, except those that need a real model.
4. **A rename and a change of behaviour are never in the same commit.** In a rename, only names change in the tests, and the number of tests does not fall. It was 1044 on 2026-12-20.
5. **The documents change in the same step as the code.** The design changes first, as [AGENTS.md](../AGENTS.md) says.
6. **The real data folder is not touched by tests.** See "Stored data" for how a conversion is tried.

## Overview

| Step | Content | Design needed first | Stored data is converted |
|---|---|---|---|
| 0 | Preparation | no | no |
| 1 | The overview and the vocabulary | no | no |
| 2 | All names | no | yes |
| 3 | The flow editor | no | no |
| 4 | Descriptions | small | no, only additions |
| 5 | Agents, sessions and harnesses | yes | yes |
| 6 | Call outputs | yes | no |
| 7 | Functions, scripts and property editors | yes | no |

MiXion cannot be used from when step 2 begins until it is finished. Each later step can be used at home before the next one begins.

## Step 0: preparation

- The documents that have been changed since 2026-12-20 are committed.
- The full check and all browser tests are run on the old code, and the result is saved. A test that fails later can then be compared with it.
- **A data folder from the old version is made for tests.** It has at least one of everything that is stored: approved clients, plugins, links, flows with earlier versions, a function, a script, shared values, agents with rules, sessions, an outside agent, a voice, a dashboard, a group with scenes, Recorder rules and history. `old-data.mjs` makes it, in a copy of that version of the repository: `node copy.mjs 7b7407f old`.

**Finished on 2026-12-22.** On the old code (commit `7b7407f`), the full check passed with 1044 tests, and all browser tests passed except `real-pi`, `skills` and `upgrade`: the first two need a real model, and `upgrade` was written again in step 2. `old-data.mjs` makes the data folder with the old version, and `old-data.ts` tells what is in it.

## Step 1: the overview and the vocabulary

**Finished on 2026-12-22.**

- [terms.html](mockups/terms.html) becomes `docs/OVERVIEW.md`, "How MiXion fits together". The drawings become SVG files. They use colours from the style of `terms.html`, so each file needs its own, for light and dark. GitHub shows Markdown as a page, but shows an HTML file as source code.
- The comparisons between "today" and "agreed" are left out. `terms.html` moves to `archive/` when step 7 is finished, since the later steps use it.
- DESIGN 3 refers to the vocabulary in the overview, so that each term is defined once. DESIGN and the guide begin with a link to the overview.

## Step 2: all names

The renames are done in this order, one or more commits for each. The number of files is counted in the code of 2026-12-22, with tests. Some of them use the word correctly and are not changed.

| # | Before | After | Files | Stored |
|---|---|---|---|---|
| 1 | `Devices@1`, its output `devices`, `device` in an identity, the page Devices | `Clients@1`, `clients`, `client`, the page Clients | 123 with the word "device" | yes |
| 2 | the permission `control` | `use` | about 59 | yes |
| 3 | operator, `operators`, `usesOperators`, `defineOperator`, the folder `operators/`, `@mixion/operators-*` | node type, `nodeTypes`, `usesNodeTypes`, `defineNodeType`, `node-types/`, `@mixion/node-types-*` | 60 | approvals |
| 4 | `OutsideAgent@1` | `McpClient@1` | 18 | yes |
| 4 | the input `tools` of agents and MCP clients | `accessRules` | about 19 | yes |
| 4 | the input `model` of agents | `languageModel` | about 23 | yes |
| 5 | the output `state` of the models for speech, Speech to text and Text to speech | `status` | about 20 | links, history |
| 5 | the status values `failed` and `problem` | `error` | about 28 | flows that compare them |
| 5 | the output `problem` of all types, and `problems` of flows | `error`, and `errors` of flows | about 40 | links, history |
| 6 | the events `began` and `heard` | `speechStarted` and `transcribed` | 11 | links, flows |
| 6 | `SpeechModel@1`, the common parent type | `AudioModel@1` | few | approvals |
| 6 | `SoundCleaner@1` | `NoiseSuppressionModel@1` | 11 | approvals |
| 6 | `video.Screen@1` | `video.VideoPlayer@1` | 4 | flows |
| 6 | no parent type for cameras | `VideoSource@1`, and `AudioSource@1` for cameras with audio | about 6 | approvals |
| 6 | "sound" and "piece", in names and texts | "audio" and "frame" | 80 and 71 with the words | no |
| 7 | texts: conversation, model server, Ask an agent, Tool for agents, Old value | session, model provider, AskAgent, Tool, stale | 65 with "conversation", 29 with "model server" | no |

- **The class `Session` in `packages/core` keeps its name,** which is the hub's side of one connection. The code around it makes clear that it is not a session with an agent. The output `clients` of `Hub@1` also stays, and lists the clients that are connected now, while `clients` of `Clients@1` lists those that are approved.
- **The ports of `Session@1` wait for step 5,** also its `state` and `problem`. They move to the harness, and would otherwise be converted twice.
- **"Question" waits for step 5,** where "message", "turn" and "question" get their new meanings.
- **The version of the protocol becomes 2.** A page or a program from before is then refused with an explanation, instead of failing in a way that nobody understands.
- **The versions of the types stay at 1,** although DESIGN 4.4 asks for a new version when a port is renamed. All stored data is converted at once, and no plugins from others exist yet. The exception is written in DESIGN 4.4.
- **`ins`, `outs`, `events` and `calls` stay in the code.** Texts for people say "input" and "output".

**A new check, `bun run check:terms`,** fails when an old term is used in code, in texts of the UI or in documents. It has a list of the terms, and a list of exceptions with a reason, such as "device" for a lamp. It becomes a part of `bun run check`, so that old terms do not come back.

**Finished on 2026-12-22,** with 1066 tests. What differs from the table, or was not in it:

- **`Flows@1` had an output `kinds`,** with the types that nodes can have. It is now `nodeTypes`, and so is the key in what the tool `flow_nodes` returns.
- **`VideoSource@1` has no `formats`,** since a child type may not change an inherited port (DESIGN 4.3). Each camera tells its format in the description.
- **Exported flows have version 2.** The editor refuses version 1, and tells which command converts the file.
- **In the protocol, each value of any stream is sent in a frame** (DESIGN 13.3). Elsewhere, a frame is one value of audio or video.
- **These names stay, with a reason:** the class `Session` in `packages/core`, the output `clients` of `Hub@1`, `problem` of a link in the protocol, the keys `mixion-sound` and `mixion-sound-name` that browsers have stored, and `devices` in the file of a flow, which has the objects that a person must replace.

`scripts/flow-models` and `scripts/dashboard-models` were run with a real model after steps 2, 4 and 5, on 2026-12-22. None of the three steps made the model worse, see [MEASUREMENTS.md](MEASUREMENTS.md).

## Stored data

| Where | What has names in it |
|---|---|
| `hub.sqlite` | types, objects, links, recorded ports, mandates, approved clients, permissions of agents, and the values of persistent objects: flows, earlier versions of flows, agents, sessions, MCP clients, dashboards, groups, Recorder rules |
| `plugins.json` | the approvals of plugins |
| the database of the Recorder | the object and the port of each history |
| files of flows that somebody has exported | types and ports |

**Where these are in the code:**

- `packages/hub/src/store.ts` has the version of `hub.sqlite`, which is 5, and refuses only data that is newer. `apps/recorder/server/store.ts` and `packages/host/src/backup.ts` have versions of their own.
- An identity is stored as `{ device, user, agent }` in mandates and in who created an object. `deployedBy` of a flow and `startedBy` of a session have a `device` too.
- The object `hub/devices` becomes `hub/clients`, so links and other references to its id change.
- An approval in `plugins.json` has the permissions, and also `operators` and `controls`. If it does not cover what the `package.json` of the plugin asks for, the plugin stops until somebody approves it again (`packages/host/src/approvals.ts`).
- `packages/` must not depend on `apps/`, so the conversion works on stored JSON and does not import the flow server.

**How it is converted:**

- **One program converts everything:** `bun mixion convert`. MiXion must be stopped. The program makes a backup first, converts a copy, and replaces the data folder only if everything succeeded.
- **The hub refuses to start with data from before,** and tells which command to run. It does the same after an old backup has been restored.
- **A port is converted by the type of its object,** and never by its name alone. An output `problem` or an event `heard` of another type is left as it is.
- **The program reports what it cannot convert,** such as the code of a script, or a flow that compares a status with the text `failed`. A person must look at those.
- **`bun mixion convert --try <backup>`** converts a copy of a backup and only prints the report. The user runs this on a backup of the real data before MiXion is started again.
- **A copy of the real data is never started as a second MiXion.** It would connect to the real Home Assistant, and two systems would control the same lamps.
- **The way back** is the earlier commit together with the backup.

## Step 3: the flow editor

- Ports and links get the shapes and colours of [terms.html](mockups/terms.html), also while a link is drawn. The colour of a linked input comes last.
- The popup of each port shows its type with the name from the code.
- A refused link tells why, and what to do instead. The texts are in one place, which the flow server uses too.
- The palette gets the groups Logic, Values, Events, Time and Display.

**Finished on 2026-12-22,** with the colour of a linked input too. [DESIGN 11.11](design/flows.md) tells how ports and links look, and `ports.mjs` tests it in a browser. These choices were not in the plan, and were made while it was built:

- **A node shows values, and the popup of a port shows its type.** The user chose this instead of types on the node.
- **A link looks the same whatever value it carries.** The line of a state that is `true` is no longer green.
- **The editor limits which values it receives,** so that values that change all the time do not burden the connection.
- **The category and the kind "show" are called "display",** also in the code, so that the palette and the code use the same term.
- **Two more refused links have a text:** a stream output to a call input, and ports whose value types differ.

## Step 4: descriptions

**Finished on 2026-12-22: every type and port of our own has a description,** and so has each argument and result of a call and each value of an event. 207 were missing in the standard types, and 48 in the connectors, the node types, the Host and the plugin template. `scripts/descriptions.test.ts` fails if one is missing. The tool `mixion_read` sends the descriptions of the ports to the model, so the model reads more text than before. It works as well as before, see [MEASUREMENTS.md](MEASUREMENTS.md).

**The rest was agreed on 2026-12-22, and is built:**

1. **An object can have a description,** an optional text in the descriptor next to `name` (DESIGN 7.1). Its owner sets it. The Explorer, the flow editor, `mixion_find` and `mixion_read` show it, and the description of the type where an object has none.
2. **The hub keeps the texts of a type that it has,** while a client that has registered the type, and may share it, is connected (DESIGN 4.5). Before, the shortest text was used, so the earlier description could win over a corrected one.
3. **Access rules stay as they were, for whole objects.** Only the documents tell more clearly which rule decides (DESIGN 14.7).

**Left out for now:** rules for single ports, and a tool of its own for each call that a rule names. They are in [PLAN.md](PLAN.md) under Agents.

## Step 5: agents, sessions and harnesses

**Finished on 2026-12-22.** The measurements with a real model show that it did not make the model worse, see [MEASUREMENTS.md](MEASUREMENTS.md). The design is in [DESIGN 14.7 and 14.9](design/agents.md). It answers the seven points at the end of "AI agents" in [terms.html](mockups/terms.html). It was built in this order:

1. The types, and the session manager with the calls that create, extend, read and remove sessions.
2. The harness object in `packages/agent`, where the shared runner is today, and then Basic.
3. Pi, with its harness wrapper.
4. Chat, the button on every page and the tile on dashboards. They use the harness for calls, and the session for what is shown.
5. The harness as a node, AskAgent and the example flows.
6. Approval requests, questions, messages and turns, in names and texts.
7. The conversion of flows that have a session as a node, of agents and of approvals, tried on a backup. Sessions are not converted: the user chose to begin without the old ones. The backup that the conversion makes still has them.
8. The guide, and the measurements with a real model.

**The data must be converted with `bun mixion convert` before MiXion is started again.** The hub refuses to start with data from before.

**What was built differs from the plan in this:**

- **The conversion works on data from before step 2 and from before step 5.** The file of a flow has version 3, the hub's data has version 7, and the history has version 3.
- **What was a session in a flow keeps its id as a harness,** so links and dashboards that use the node still work.
- **`uses` of `McpClient@1` became `toolCalls`** too, with `status` instead of `state`.
- **A person can choose another agent for a session in Chat,** and how long the session is kept.
- **A new test compiles the template of each Vue component,** since the type check does not notice a tag that is closed twice, and the page could then not be built.

**New tests** cover what did not exist before: only the harness of a session can add entries, a session has at most one harness, also when two clients ask for one at the same time, a forged approval is refused, a restart in the middle of a turn, a session that goes from Pi to Basic and back, a session that is longer than 1 MB, and a change of an agent that applies from the next turn.

## Step 6: call outputs

**Finished on 2026-12-22.** [DECISIONS.md](DECISIONS.md) has what was agreed, under "Call outputs". The design is in DESIGN [4.1 to 4.5](design/types.md), [8 and 9](design/objects.md), [11.3, 11.4 and 11.11](design/flows.md) and [14.7](design/agents.md).

- **A type has a fifth section of ports, `callers`,** and a call can have a time limit, `seconds`.
- **Three calls return a result that they did not return before:** `send` of Text, `ask` of `AskAgent`, and `use` of `Tool`.
- **`Tool` and `ai.Tool` have version 2,** and version 1 is gone. A flow with `ai.Tool@1` shows an error on that node until a person updates the node, removes the link to `answer`, and links `run` to what gives the answer.
- **Scripts have call outputs and results** in the present form. Step 7 replaces the form.
- **`Tool` stays as a standard type,** since other plugins can offer tools too, and agents find tools by it.
- **An agent cannot create the node Tool in a flow.** The tag `ai` has always prevented that, so that an agent cannot give itself more tools.

## Step 7: functions, scripts and property editors

The design covers the interface for plugins that add other languages, property editors, the shared code editor, and "New function" and "New script" in the palette. See Flows in [PLAN.md](PLAN.md).

**Proposed on 2026-12-22, and not yet designed:** when a person saves a function or a script, the editor offers to update all nodes with that type at once. Today, saving makes a new version that only the node it was opened from gets, and the person then updates the others with "everywhere" ([DESIGN 11](design/flows.md), "Versions").

## The tests

| Tests | What happens to them |
|---|---|
| 99 test files, about 16,000 lines | They are renamed together with the code in step 2. New behaviour gets new tests from step 4. |
| JSON cases in `packages/protocol-tests` | They are changed to protocol 2, and `sounds.json` becomes `audio.json`. Cases for call outputs came in step 6. |
| Browser tests in `scripts/agentScripts` | They find elements by the texts of the UI, so nearly all of them change in step 2. `outside.mjs` becomes `mcp.mjs`. New ones test the port symbols and refused links in step 3. |
| `upgrade.mjs` | It converts the data folder from step 0, and then uses it. |
| Tests of the conversion | They are written before the program. Each row of "Stored data" has at least one, and one test runs the conversion twice, where the second run changes nothing. |
| `check-boundaries`, `affected.ts` and `ALSO_READ` | They get the new names of folders. |
| `scripts/flow-models` and `scripts/dashboard-models` | They change with the names. They are run with a real model after steps 2, 4 and 5, since other words can change how well a model works. This needs the graphics card, so the user is asked first. |

## The documents

| Document | Step | What changes |
|---|---|---|
| `OVERVIEW.md` | 1 | New |
| [DESIGN.md](DESIGN.md) | 1, 2 | The vocabulary, the parts, the names |
| `design/types.md`, `values.md`, `objects.md`, `streams.md`, `network.md` | 2, 4, 6 | Names and frames, then descriptions, then call outputs |
| `design/flows.md`, `controls.md` | 2, 3, 7 | Node types, then port symbols, then functions and property editors |
| `design/permissions.md` | 2 | Clients and `use` |
| `design/agents.md` | 2, 5 | Names, and then a new text |
| `design/models.md`, `voice.md`, `connectors.md` | 2 | The kinds of models, audio, `VideoSource` |
| `design/host.md`, `dashboards.md`, `certificates.md`, `look.md` | 2 | Names |
| [userguides/](userguides/) | 2, 3, 5 | What people see. The guide also explains state, events, streams, stale values and links |
| [AGENTS.md](../AGENTS.md), [DEVELOPMENT.md](DEVELOPMENT.md), [README.md](README.md), [PLAN.md](PLAN.md) | each | Commands, folders and rules |
| The READMEs in `templates/plugin`, `packages/protocol-tests`, `scripts/agentScripts` and `scripts/trials` | 2 | Names |
| Texts that models read: `make-a-flow`, the prompts in `packages/agent` and `connectors/pi`, `house-rules` | 2, 4, 5 | Names, and how tools are described |
| Texts in the UI, and the `package.json` of each plugin | 2 | Names |
| `examples/` and `templates/plugin` | 2, 5 | Names, and flows with a harness |

**The archive and earlier decisions are not changed,** since they tell what was true then. DECISIONS.md gets a table with the old and the new terms, so that they can still be read.

## Main risks

| Risk | What we do |
|---|---|
| The conversion loses something in a real home | A backup is made first, the conversion works on a copy, and the user tries it on a backup first |
| A name is renamed where it meant something else | One term at a time, by hand where a word has several meanings, and by type in stored data |
| MiXion is started in the middle of step 2 | The first commit of step 2 makes the hub refuse data from before |
| Tablets and browsers show an old page | Protocol 2 refuses them with a text that says to load the page again |
| Models work less well with the new words | They are measured before and after with the same tasks |
| Step 5 grows too large | Its design is agreed on first, and steps 1 to 4 are useful without it |
