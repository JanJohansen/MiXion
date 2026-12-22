# Agents and sessions

A part of the [design](../DESIGN.md), which tells where each section is.

### 14.7 Agents, sessions and harnesses

An agent is configuration, a session is a log, and a harness does the work for one session. [OVERVIEW.md](../OVERVIEW.md#ai-agents) has the model and the terms. A flow, a program and the app Chat use the same objects in the same way.

| Type | What it is | Owner |
|---|---|---|
| `Agent@1` | The configuration: `languageModel`, `instructions`, `accessRules` and more. | The server of Chat, or the flow server for a node |
| `Session@1` | A reference to the file with the log, and a few settings. | The session manager |
| `SessionManager@1` | Creates sessions, adds entries to them, lists them, and removes the old ones. There is one, `plugin-chat/sessions`. | The server of Chat |
| `Harness@1` | The parent type of all harness types. | |
| `basic.Harness@1`, `pi.Harness@1` | A harness type. Each object is the work with one session. | The plugin that offers the type |

The model provider (14.6) gets the model requests from the harness. None of these knows how the others are made, so Chat works with every harness type and every model provider.

**A harness type** is a type that extends `Harness@1` and is offered by a plugin. The list of harness types is therefore the list of such offers.

- **The tag `tools` tells that the harness type can use tools** (4.6).
- **`harnessType` of an agent** is the name of a harness type, such as `pi.Harness`. Without one, the session manager chooses the first that fits: one with the tag `tools` if the agent has access rules, skills or access to flows, and otherwise one without.
- **`languageModel` is a value:** a provider, and the name of one of its models. Without a name, the provider's first model is used.
- **`packages/agent` does what is the same for all harness types:** the queue, the entries, making the model ready, the tools for MiXion's objects, asking people, and what happens after a restart.

**A session**

| Port | Kind | Purpose |
|---|---|---|
| `agent` | State input | The agent that answers. Another one can be chosen, and applies from the next turn. |
| `keep` | State input | The session is never removed by itself. |
| `keepDays` | State input | How many days after its last use this session is removed. Without a value, the session manager decides. |
| `thinking`, `readAloud` | State inputs | Used instead of those of the agent. |
| `file` | State output | The path of the file with the log, on the machine that MiXion runs on. |
| `startedBy` | State output | The client or the node that started the session. |
| `harness` | State output | The harness that works with the session now. Empty if there is none. |
| `lastUsed`, `usage` | State outputs | When the session was last used, and its tokens in all. |
| `entry` | Event output | Reports each new entry. Its history has the earlier ones. |

**A session has no calls.** The title is the name of the object, and the session manager changes it. Everybody with `read` for the session can read it.

**A harness**

| Port | Kind | Purpose |
|---|---|---|
| `agent`, `session` | State inputs | What the harness uses. Without an `agent`, it uses that of the session. Without a `session`, it begins a new one. |
| `send` | Call input | A message, perhaps with pictures. The call returns at once, and the message waits for its turn. |
| `stop` | Call input | Stops the turn, and forgets the messages that wait. |
| `reply` | Call input | Answers an approval request or a question. |
| `retry` | Call input | Does the latest turn again. |
| `status` | State output | `idle`, `loading` (the model provider is starting), `working`, `waiting` (for a person) or `error`. |
| `error` | State output | Why it failed. It has a text exactly when `status` is `error`. |
| `answer` | State output | The latest complete answer, easy to link to a display. |
| `currentSession` | State output | The session that the harness works with, also when it has begun one itself. |
| `partial` | State output | The answer that is being written, saved about once a second. |
| `queued` | State output | The messages that wait for their turn, with the names of their pictures. |
| `requests` | State output | The approval requests and questions that wait for a person. |
| `speed` | State output | Tokens per second in the latest answer, measured by the harness. |
| `writing` | Stream output | The text of the answer without what the model thinks, for something that reads it aloud. It starts anew after each tool call. |
| `part` | Event output | A part of the answer or of what the model thinks, where in the text it belongs, and the `id` that the entry will get. |
| `answered` | Event output | The complete answer. |

- **A change of the agent applies from the next turn,** in all sessions that refer to it. Without its agent, a harness cannot answer.
- **An answer is never shown as HTML.** A model can be fooled into writing anything, so Chat shows no HTML or pictures from it.
- **The agent of a session can be changed in Chat,** at the top of the session, where a person also chooses how long the session is kept.
- **Chat first shows the latest entries of a session,** and "Show earlier entries" gets more. A text that was shortened has "Show all of it".
- **Chat shows the `warning` of the model provider,** since people notice there that something is slow.

**The file of a session**

The session manager has a folder for each session in its data folder, `plugins/chat/sessions/<key>/`, with `session.json` (title, agent and settings), `entries.jsonl` and `pictures/`. A backup includes them, and to remove a session is to remove its folder.

- **The log is one file with one JSON object in each line, and the object `Session@1` only refers to it.** The file can have any size, and no text in it is cut. The hub never stores the entries, so its limits do not apply: 1 MB for a message, 4 MB for the values of an object, and 1000 persistent objects for each client.
- **Programs on the same machine read the file.** A harness does this when it begins to work with a session.
- **Only the session manager writes to the file.** A harness adds entries with the call `append`, which takes a long entry in parts.
- **Browsers and other clients read the event `entry` and its history** (6.4): `session.events.entry.follow({ last: 200 })` gives the latest 200 entries, and then each new one. Texts above 20,000 characters are shortened there, and the entry then has `isShortened`. The call `whole` of the session manager returns a part of the whole entry.

| Field of an entry | Meaning |
|---|---|
| `id` | Given by the harness, and used once in a session. |
| `time` | Given by the session manager. Each entry gets a time of its own, at least a millisecond after the one before, since the history keeps one value for each millisecond. |
| `turn` | The `id` of the entry that began the turn: a `message` or a `retry`. |

An entry also has exactly one of these fields, which tells what it contains:

| Field | Contains |
|---|---|
| `message` | `text`, the names of the `pictures`, and `by`, the identity of whoever sent it. |
| `answer` | `text`, `thinking`, `model`, and `isStopped` if it was not completed. |
| `toolCall` | `tool`, `arguments`, and `title`, which is the text that people see. |
| `toolResult` | `toolCall`, the id of the entry that it belongs to, `text`, and `isError`. |
| `approvalRequest`, `question` | `title`, `text` and `options`. |
| `reply` | `request`, the id of the entry that it answers, `answer`, and `by`. A person can thus see later who allowed what. |
| `systemPrompt` | What was sent to the model, when it differs from the one before. |
| `summary` | `text`, and `firstKept`, the first entry that is still sent whole. |
| `retry` | `message`. What came after this message is no longer in the context, but stays in the log. |
| `usage` | `input`, `output` and `seconds`. |
| `error` | The text that explains why the turn failed. |
| `data` | What only one harness type needs, by its name: `{ "pi.Harness": [ … ] }`. The event `entry` leaves out such entries. |

- **Entries are only added, and never changed.** This is why an answer that is being written is not an entry yet, but the output `partial` of the harness.
- **An unknown field is allowed.** Chat shows an entry that it does not know as one line with the name of the field.
- **A harness type uses its own `data` for a turn if there is any,** and otherwise the other entries of the turn. A session can thus go on with another harness type.

**One harness for each session**

1. **Every harness begins with the call `claim`,** also one that is a node in a flow. The session manager checks that the client that calls owns the harness, and that no other harness has the session. It then sets the output `harness` of the session.
2. **`append` is only for the client that owns the harness of the session.** The hub tells which client calls. A browser, a flow, an MCP client or a model can therefore not add an approval that nobody has given.
3. **`open` returns the harness of a session,** and creates one if there is none. Chat calls it before each message. Two browsers get the same harness, since the session manager handles one call for a session at a time.
4. **The session is free again** when the harness has been removed, or has claimed another session. If its plugin is not running, `open` creates another harness only if the agent now has another harness type that runs. The harness that comes back is then refused, and has the status `error`.
5. **A harness that the session manager has created is removed after 30 minutes without use.** It must be idle, with nothing in its queue. "Always in this session" is then forgotten, and the person is asked again.
6. **When the agent gets another harness type,** `open` replaces the harness if it is idle. The new one reads the same session. A node in a flow is never replaced, since the node decides the harness type.

**What this does not prevent:** a plugin with a harness type can add anything to the sessions that its own harnesses work with, and a program on the machine can change the files. To approve a plugin is to trust it.

**After a restart,** a harness adds what was written of an answer as an `answer` with `isStopped`, and gets the status `error`. The turn can be done again. If the session manager is away, the harness waits with its entries, and adds them before the next model request.

**Pictures** can be sent with a message, if the provider says that the model can see. They are chosen, pasted or dropped in Chat.

- **At most 4 at a time.** The browser makes them smaller, since a call can have 1 MB in all. They are sent as JPEG, so what was transparent is white.
- **They are files in the folder of the session,** and an entry only has their names. The harness gives them to the session manager with `savePictures`, and Chat gets one with `picture`. What a file is is decided by its first bytes, and only JPEG, PNG, WebP and GIF are taken.
- **A model that cannot see** never gets them. If the agent was given such a model after the message was sent, the harness says so instead of answering as if there were none.
- **Basic sends the latest 8** of a session again with each message, and tells the model about the others.
- Somebody who may only read a session cannot see its pictures, since that is a call.

**How much a model thinks** can be chosen for models whose provider tells which levels they have: `off`, `on`, `minimal`, `low`, `medium`, `high`, `xhigh` and `max`.

- **The agent has a level** in its input `thinking`. The input with the same name on a session is used instead, from the next turn. Without any, nothing is sent about it, and the model does as it usually does.
- **A level that the model does not have is not used,** such as after another model was chosen.
- It is sent as `reasoning_effort`, where `off` is `none`. For a model that can only think or not, `on` is sent as `medium`, which such servers take as a yes.

**What an agent may do**

An agent acts for whoever asks it (12.3). It may do what that person may do, within the rules of the agent and the limits of the harness.

- **Each message has its own asker,** also when several people write in the same session. If a message waited while the plugin of the harness was restarted, nobody is behind it any more. An agent that uses objects then says that the message must be sent again.
- **In a flow nobody asks.** The agent acts for the one who deployed the flow, through the flow's mandate (12.3). Its own rules still count.
- **An administrator can decide otherwise for an agent,** in Administration. It then has permissions of its own, whoever asks it (12.3).
- **It asks before it edits,** whatever its rules say. The person can answer "always in this session", but not for a deploy.

These inputs of the agent decide what it may do, where it works with files, and which skills it has:

| Input | Meaning |
|---|---|
| `accessRules` | the access rules, which tell what it may do with MiXion's objects. Without any, it may do nothing with them |
| `ownTools` | the harness's own tools, for files and commands: `off`, or `ask`, which it is from the start |
| `folder` | where it works with files. Without one, each agent has a folder of its own in MiXion's data folder |
| `skills` | the skills that have been chosen for it, see below |
| `flows` | whether it can see flows and make drafts of them: `off`, `read` or `draft` (11.10) |

**MiXion's objects.** An agent gets four tools: `mixion_find`, `mixion_read`, `mixion_set` (an input) and `mixion_call`. Those for flows (11.10) and dashboards (14.16) are extra. One tool for each call of each object would be hundreds in a house with Home Assistant. `mixion_find` looks for words in the name, id, type, labels and description of an object, and for the whole name of an input or an output, so "kitchen temperature" finds "Kitchen air" if that has a `temperature`. Rules say which objects they work on:

```json
{
  "all":     { "access": "use" },
  "heating": { "select": { "type": "homeassistant.Thermostat@1" }, "access": "ask" },
  "locks":   { "select": { "type": "DoorLock" }, "access": "none" },
  "office":  { "select": { "type": "Lamp", "labels": { "room": "office" } }, "access": "read" }
}
```

- `access` is `none`, `read`, `ask` (read, and ask a person before each change) or `use`. A `select` can have `object`, `type` and `labels`, and all that are given must fit.
- **One rule decides for each object, and the rules are not added together.** A rule for one object can therefore give it more or less access than a rule for all lamps. This is the order:
  1. a rule with the id of the object
  2. a rule with a type that the object has
  3. a rule with only labels
  4. a rule for all objects

  If several are equal, the one with most labels decides, and then the strictest. If no rule fits, the agent has no access.
- **Several objects** are chosen with their type, with a label such as `room: kitchen`, or with one rule for each.
- **The chat app shows one choice for everything,** which for a new agent is `use`. An agent made in another way may do nothing from the start. Other rules are written in the Explorer for now.
- **The rules are checked by MiXion, not by the model.** A name or a text from a device could contain instructions that fool a model, but it still cannot do more than the rules allow.
- **Never allowed:** objects whose types have the tag `ai` or `system`, such as agents, sessions, harnesses, model providers, flows, the Host and the hub, and nodes in flows. An agent could otherwise answer its own requests, change agents and their rules, or approve devices, plugins and permissions. This counts whoever asks, since a text from a device can fool a model without the person noticing. There are two exceptions: a flow that has been made a tool, which can only be used as that, and the tools that make flows (11.10).
- **Models send values of the wrong type,** such as `"True"`. What is clear is converted, and the rest is refused with an explanation that the model can use.
- **An answer never begins without the tools that the agent should have.** A model that lacks a tool may pretend that it used it. The chat app therefore also shows what was done, and not only what the model says about it.

**Files and commands** give an agent everything that MiXion's user account on the machine can do, including reading MiXion's keys. The folder is where it starts, and not a fence.

- **It asks each time.** A person can answer yes, no, or "always in this session", which counts for that kind of tool call until the harness is removed or its plugin restarts.
- **Only those with the permission `system` can say yes.** Others can use the agent, but a command waits for somebody who may allow it.
- **An agent can be trusted** with the call `trust`, which also needs `system`. It then does not ask, and can only be used by those with `system`. This is an output, `isTrusted`, and not a setting, so that it does not come along when a flow is copied. If the agent is changed, the trust ends.

**Asking people.** A request in `requests` has a title, a text, and the possible answers, or none if any text will do. The harness adds it to the session, and has the status `waiting` for as long as it takes. The reply is added too, with who gave it. The chat app shows the request in the session and in the list. The manager has the event `needsPerson`, such as for a message to a phone, also for MCP clients (14.10). In a flow nobody may be there, so an agent for flows should use rules without `ask`.

**Instructions and skills that agents share**

An agent is complete in itself, with its instructions typed on it. What several agents use is a file, and an object shows it:

| Type | File | What it is for |
|---|---|---|
| `Instructions@1` | `instructions/<name>.md` | its output `text` is linked to the input `instructions` of any number of agents |
| `Skill@1` | `skills/<name>/SKILL.md` | something an agent reads only when it needs it. It begins with a `description` that says when, and its folder can have other files, also programs. The format is the same as in Pi, Claude Code and GitHub Copilot |

- **The file is what counts.** It can be changed in MiXion or in any editor, and the object follows within a second. There is no other copy that could differ.
- **The server of the chat app has them** in its data folder, `plugins/chat`. Other folders with `instructions/` or `skills/` in them can be added in its settings, such as the `.claude` folder of a repository. They can only be read, unless the setting says that they may be changed too.
- **A harness can show skills of its own.** Those that Pi writes for itself are objects too, so that other agents can use them (14.9).
- **The call `save`** can be given the `version` that was read. It then fails if somebody has changed the file since.
- **Nothing is deleted.** The call `remove` moves the file to the folder `trash` in the data folder of its owner. Agents that were linked to instructions keep the latest text as their own.
- **Changing a skill needs the permission `code`,** since it can have programs, and an agent does what it says.
- **New ones** are made with `plugin-chat/files`, of the type `AgentFiles@1`, or by making the file.
- **A skill is used from the next turn,** like what the agent may do. If one that was chosen is not there any more, this is shown among the messages, and the agent answers without it.
- **A skill can be read without asking,** also by an agent that may not use files. To run a program in it is a command like any other.
- The harness must run on the same machine as the files of the skill.

**In a flow**

- **The node is a harness,** such as "Basic" or "Pi" in the palette. Its agent is a node too, whose output `agent` is linked to the harness, or one from the chat app, chosen as a setting. The node decides the harness type, so `harnessType` of its agent is not used.
- **A message** comes from an event with a `text`, such as from Text or Text box (11.4, 11.7). The output `answer`, or the event `answered`, goes on to the rest of the flow.
- **It begins a session of its own** with the first message, and goes on with it. A session can also be chosen in its setting `session`.
- **When the node is removed, its session stays,** since a log is what somebody may want to read afterwards. It is removed like other old ones, unless its `keep` is on.
- **`AskAgent` has a new session for each question,** where the agent knows nothing from before. Its call `ask` takes a text, and returns the answer as `text` when the agent has answered, which may take an hour. Its output `answer` has the latest answer, and its event `answered` has the `question`, the answer as `text`, and the `session`. An event that is linked to `ask` gets no result, so the flow then uses `answered`. Questions wait for each other, at most 200, and the output `queued` shows them. They also go on after a restart, but whoever waited for the result of `ask` then gets an error, and only `answered` has the answer. If one fails, the output `error` says why, its session is kept, and the next one begins. While no harness is running, they wait. Each node has a queue of its own, and all sessions from one node are one group in the chat app. They are cleaned up like other old ones. Both the node and the manager belong to the server of the chat app.
- **`ai.Tool` makes the flow a tool that agents can use,** see below.
- **The chat app shows the session of a node** with the others, marked "in a flow", and people can take part in it. The agents of flows are not listed there, since they are changed in the flow.
- **A session is not removed while a node works with it.**

**A flow as a tool**

The node type `ai.Tool` has a `name` and a `description`, which the model reads. An agent that is asked about the weather can thus use the tool `flow_weather`, next to the four for MiXion's objects.

- **When an agent uses it,** two things happen, and both get the `text` that the agent wrote:
  - The event `used` is sent. It can be linked to any number of calls and inputs, such as to turn off several lamps.
  - The call output `run` calls the one call that it is linked to, and the agent goes on with the `text` of the result. The call can be `send` of Text, `ask` of AskAgent, or a call of a script.
- **Without a link from `run`,** the agent is told at once that the tool was used. The agent is then not told whether what `used` started has succeeded.
- **Several can use it at once,** at most 50, since each call has a result of its own. Without a result within `seconds`, which is 60 from the start, the agent is told that the flow did not answer. If the call fails, or the flow is stopped meanwhile, the agent is told why.
- **The rules of the agent decide,** as for any object, with the type `Tool`. It needs `use`, or `ask`. To `read` is not enough, since a flow can do anything, also what the agent itself may not.
- **The tools are there while the flow runs,** also for MCP clients (14.10).
- **Other plugins can offer tools too.** Any object that extends `Tool@2` is one. Its call `use` returns the `text` for the agent, and may take an hour (4.1). The object itself ends the call after its setting `seconds`.
- **Version 1 of `Tool` and of `ai.Tool` is not there any more.** It had the event `finished` and the call `answer`, and could only handle one use at a time. A flow with a node of version 1 shows an error, until a person has updated the node and linked `run` instead of `answer`.

**The session manager**

| Call | Who uses it | What it does |
|---|---|---|
| `start` | Chat, the button on every page | Creates a session, gets a harness, sends the first message, and returns the ids of both. If the message cannot be sent, no session is left behind. |
| `open` | Chat | Returns the harness of a session, and creates one if there is none. |
| `claim` | A harness | Takes a session, or a new one, for this harness. Returns the session and its folder. |
| `append` | A harness | Adds entries to the session that it has claimed. |
| `savePictures` | A harness | Saves pictures in the session that it has claimed, and returns their names. |
| `picture`, `whole` | Chat | Returns a picture, or a part of an entry that was shortened. |
| `rename`, `remove`, `cleanUp` | Chat | Changes the title of a session, removes those that fit, or removes the old ones now. |

- **The output `sessions`** has the title, agent, model, harness type, status and last use of each.
- **What started a session is remembered:** a person, or a node in a flow. Nobody has to mark the recurring ones. All from the same node are one group, which the chat app shows as one line, such as "Should the heating be on? (212)".
- **Old sessions are removed** when they have not been used for `keepDays`, which is 30 from the start. 0 means never.
- **A session can have a time of its own** in its input `keepDays`, which is used instead of the rules and the usual time. 0 means never here too.
- **Never removed by itself:** a session with its input `keep` on, one that a node in a flow works with, and one that is working or waiting for a person.

`rules` gives some of them another time, in the same way as in the Recorder:

```json
{
  "recurring": { "select": { "startedBy": "flow" }, "keepDays": 2 },
  "heating":   { "select": { "node": "plugin-flow/heating/ask" }, "keepDays": 14, "keepLast": 10 },
  "trials":    { "select": { "agent": "plugin-chat/test", "model": "qwen" }, "keepDays": 7 }
}
```

- A `select` can have `startedBy` (`person` or `flow`), `node`, `agent`, `model` (a model or a provider) and `harnessType`, and all that are given must fit.
- `keepLast` keeps that many of the newest in each group, even if they are older.
- If several rules fit, the longest time is used, so the questions about heating are kept for 14 days and not 2. `keepDays` of the manager is used only if no rule fits.
- **`remove`** uses the same `select` to clean up by hand. With `isTrial`, it only counts them.

### 14.9 Pi

The connector `pi` offers the harness type `pi.Harness@1`, which works with [Pi](https://pi.dev), a harness made by others. It is approved like any other plugin, and asks for `read` and `use` of everything, since the access rules of each agent decide the rest. Pi runs in the connector's own process.

- **It has its own fixed version of Pi.** An update of Pi cannot change what the house does. A new version comes with a new version of MiXion, when it has been tested.
- **The agent's instructions replace Pi's own,** which are for writing programs. Pi is also told about the home, its folder and its configuration.
- **It asks** before it changes files, runs commands, or uses what an extension or an MCP server has added. It may read in its own folder, in its skills, in Pi's manual and in its configuration without asking, but not the files that can have keys.
- **Pi keeps no copy of the session in files of its own.** When a harness begins, the harness wrapper reads the file of the session and gives Pi the entries. A turn that Pi has done is given to Pi as Pi made it, from the field `data`. Other turns, such as those of Basic, are made from the common fields.
- **After each message and tool result,** the wrapper adds what Pi has added since. A picture in Pi's entries is replaced by its name, and is put back when the session is read.
- **Pi makes a long session shorter** before the limit of the model. The summary is an entry in the session, and what it replaces stays in the log. If the model provider answers that the session is larger than the context, Pi makes the session shorter and tries once more. Pi recognises this by the text of the error, so `connectors/pi/overflow.ts` adds a text that Pi knows to the errors of Seppia.
- **What it runs does not get MiXion's key.** The environment of commands does not have it. A command that somebody says yes to can still find it in the data folder.

**It is configured like any other Pi.** The connector has a folder with Pi's normal files, `plugins/pi/config` in the data folder: `settings.json`, `mcp.json`, `AGENTS.md`, `SYSTEM.md`, `extensions/`, `skills/`, `prompts/`. They count for all agents that use Pi. A setting can choose another folder, such as that of a Pi that somebody uses in a terminal. Without that, nothing from outside MiXion is used, so agents behave in the same way on every machine. The model always comes from the agent.

**It can extend itself.** When somebody asks for it, Pi reads its own manual and writes an extension, a skill or a setting, after somebody has said yes to each file. `pi install` in a command installs a package for this Pi.

- **The skills in its configuration are objects too,** such as `plugin-pi/skill-weather`. All of Pi's agents that may use files have them already, and others can be given them. They can be changed in MiXion, but only if the configuration is MiXion's own.
- **A change is used from the next turn,** in all sessions. The files are looked at before each turn, so this is also true when a person edits them.
- **A mistake is shown among the messages** and does not stop the session, so that Pi can repair it. The tool `pi_check_config` finds mistakes before they are used.
- **An extension runs in the connector, with everything that the machine's user may do.** To say yes to one is to trust it completely, in the same way as a plugin.
- **Questions from extensions** are shown in the chat as requests. What only makes sense in a terminal, such as colours and keys, is left out.
- **A folder that an agent works in can have files for Pi** in `.pi`. These are not used, since opening a folder is not the same as trusting the programs in it. `AGENTS.md` is read.

### 14.10 MCP clients

The connector `mcp` lets programs with an agent of their own, such as Claude Code or a Pi in a terminal, use the objects in MiXion. They connect with [MCP](https://modelcontextprotocol.io), and get the same four tools as our own agents, from the same code: find, read, set and call. In the terms of MCP, the connector is the MCP server, and each program is an MCP client. The connector is approved like any other plugin, and asks for `read` and `use` of everything, since the access rules of each MCP client decide the rest.

**Each MCP client is an object** of the type `McpClient@1`. It is made in the chat app, under "MCP clients".

- **Its input `accessRules` has access rules like those of an agent** (14.7). A new one may only read. A change is used from the next tool call, without connecting again.
- **It can never use** agents, sessions, flows, the administration, or itself, like our own agents.
- **It has a token,** which the call `newToken` makes. It is shown once, with the text to paste into the program. Only a hash of it is saved. A new token replaces the one before and ends what was begun with it, and a removed object's token stops working.
- **It asks people** through its `requests`, where the rules say `ask`. The chat app shows them, and the manager tells about them with `needsPerson`. "Always" counts until MiXion restarts. Most programs give up after a minute without an answer, so they are told every 15 seconds that a person has not answered yet. If a program still gives up, nobody is asked any more, and nothing is done.
- **What it has done is in `toolCalls`,** the latest 100, with the time, the `status` (`running`, `done` or `error`) and the result. Nobody has to trust what the program says about it. What was only read is forgotten before what was changed.

**Only programs on the same machine can connect,** at `http://127.0.0.1:7440/mcp`. A setting changes the port. The connector looks at the host and the origin of each request, so that a web page cannot use it, also if its name leads to this machine. From other machines it needs the certificates in 12.6.

**The connector remembers nothing between two requests,** except the tokens and what is shown on the objects. So a program goes on after a restart of MiXion, and both the older versions of MCP and the one from 2026-07-28 can be used.

Flows that are tools are listed too, while they run. All tools are always listed, also to an MCP client that may only read, since many programs ask for the list only once. The answer then says what it may not do, and where a person can allow it.

**Later:** asking the program's own user, which MCP calls elicitation, instructions and skills as its prompts and resources, and login through the browser. Files and commands are not offered, since the programs have their own.
