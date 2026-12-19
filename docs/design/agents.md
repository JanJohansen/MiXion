# Agents and conversations

A part of the [design](../DESIGN.md), which tells where each section is.

### 14.7 Conversations with AI models

A conversation is an object. The chat app shows it, but a flow or a program can use it in the same way. Four kinds of objects are involved, each with one owner:

| Type | What it is | Whose object |
|---|---|---|
| `Agent@1` | a definition: `model`, `instructions` and perhaps a `harness`. It does nothing by itself | the server of the chat app |
| `Harness@1` | a program that can run conversations. Its out `sessionType` is the type of its sessions | the plugin for that harness |
| `Session@1` | one conversation with an agent. Any number can use the same agent | the harness that runs it |
| `SessionManager@1` | starts conversations in any harness, lists them, and removes old ones. There is one, `plugin-chat/sessions` | the server of the chat app |

The fifth is the model provider (14.6), which the harness sends its requests to. None of them knows what the others are made of, so the chat app works with every harness and every model server.

- **Each harness has its own type of session,** such as `basic.Session@1`, which extends `Session@1`. The hub gives a request for a new object to the first one who offers the type, so with one type for all, nobody could choose the harness.
- **`model` is a value:** a provider, and the name of one of its models. Without a name, the provider's first model is used.
- **An agent without a `harness`** is run by the first that fits: one that can use tools if the agent may use something, and otherwise the simplest. The harness tells this with its out `usesTools`.

**The harness `basic`** sends the conversation to the model and shows the answer, without tools. **Pi** can use tools (14.9). `packages/agent` does what is the same for all harnesses: the queue, the messages, making the model ready, the tools for MiXion's objects, asking people, and what happens after a restart.

**A session**

| Outs | Meaning |
|---|---|
| `state` | `idle`, `loading` (the model server is starting), `working`, `waiting` (for a person) or `failed` |
| `answer` | the latest complete answer, easy to link to a display |
| `messages` | the latest 200 messages, with what the model thought. One with the role `tool` is something that was done |
| `uses` | for those: what the tool was given, what it returned, and whether it worked. Long texts are cut |
| `requests` | what it asks a person |
| `queued` | questions that wait for their turn. `queuedPictures` has the pictures of each |
| `definition` | what it got from its agent |
| `outdated` | its agent has been changed since |
| `usage`, `lastUsed`, `problem` | tokens in this conversation, when it was last used, and why it failed |
| `speed` | tokens per second in the latest complete answer, measured by the harness, so it works with any model server |

| Calls | Meaning |
|---|---|
| `send` | a question, perhaps with pictures. It returns at once, and waits for its turn if an answer is being written |
| `picture` | a picture that was sent with a message, by its name |
| `reply` | answers a request |
| `stop` | stops the answer, and forgets the questions that wait |
| `retry` | asks the latest question again |
| `update` | goes on with the agent as it is now |
| `rename` | gives it another title. The first is made from the first question |

The event `piece` is a part of an answer and where in the text it belongs, and `answered` is the whole of it. The out `writing` is a stream of the text alone, without what the model thought, for something that reads it aloud. It starts anew after each tool, and ends when that text is complete.

- **It keeps the definition that it started with,** also when the agent is changed or removed, until somebody calls `update`. A node in a flow does this by itself.
- **An answer that is being written is also saved in `messages`,** about once a second. Somebody who comes in the middle gets what is there, and adds the pieces that follow.
- **It is saved by the hub,** so it can be read while the harness is not running, and goes on after a restart. An answer that was interrupted is marked as not complete, and can be asked for again.
- **Everybody with `read` can see a conversation.**
- **The chat app shows the `warning` of the model server,** since people notice there that something is slow.
- **An answer is never shown as HTML.** A model can be fooled into writing anything, so the chat app shows no HTML or pictures from it.

**Pictures** can be sent with a question, if the provider says that the model can see. They are chosen, pasted or dropped in the chat app.

- **At most 4 at a time.** The browser makes them smaller, since a call can have 1 MB in all. They are sent as JPEG, so what was transparent is white.
- **They are files,** in the data folder of the harness, and a message only has their names. They are removed together with the last message that has them. What a file is is decided by its first bytes, and only JPEG, PNG, WebP and GIF are taken.
- **A model that cannot see** never gets them. If the agent was given such a model after the question was asked, the conversation says so instead of answering as if there were none.
- **Basic sends the latest 8** of a conversation again with each question, and tells the model about the others. Pi has its own copy of the conversation.
- Somebody who may only read a conversation cannot see its pictures, since that is a call.

**How much a model thinks** can be chosen for models whose provider tells which levels they have: `off`, `on`, `minimal`, `low`, `medium`, `high`, `xhigh` and `max`.

- **The agent has a level** in its in `thinking`, which is a part of the definition. The in with the same name on a conversation counts before it, from the next question. Without any, nothing is sent about it, and the model does as it usually does.
- **A level that the model does not have is not used,** such as after another model was chosen.
- It is sent as `reasoning_effort`, where `off` is `none`. For a model that can only think or not, `on` is sent as `medium`, which such servers take as a yes.

**What an agent may do**

An agent acts for whoever asks it (12.3). It may do what that person may do, within the rules of the agent and the limits of the harness.

- **Each question has its own asker,** also when several people write in the same conversation. If a question waited while the harness was restarted, nobody is behind it any more. An agent that uses things in MiXion then says that it must be asked again.
- **In a flow nobody asks.** The agent acts for the one who deployed the flow, through the flow's mandate (12.3). Its own rules still count.
- **An administrator can decide otherwise for an agent,** in Administration. It then has permissions of its own, whoever asks it (12.3).
- **It asks before it edits,** whatever its rules say. The person can answer "always in this conversation", but not for a deploy.

Some ins of the agent also decide what it may do, and also where it works with files and which skills it has. They are not a part of the definition that a conversation keeps: a change counts in all of its conversations from the next question, so that something can be taken away. Without its agent, a conversation may do nothing.

| In | Meaning |
|---|---|
| `tools` | rules for MiXion's objects. Without any, it may do nothing with them |
| `ownTools` | the harness's own tools, for files and commands: `off`, or `ask`, which it is from the start |
| `folder` | where it works with files. Without one, each agent has a folder of its own in MiXion's data folder |
| `skills` | the skills that have been chosen for it, see below |
| `flows` | whether it can see flows and make drafts of them: `off`, `read` or `draft` (11.10) |

**MiXion's objects.** An agent gets four tools: `mixion_find`, `mixion_read`, `mixion_set` (an in) and `mixion_call`. Those for flows (11.10) and dashboards (14.16) are extra. One tool for each call of each device would be hundreds in a house with Home Assistant. `mixion_find` looks for words in the name, id, type and labels, and for the whole name of an in or an out, so "kitchen temperature" finds "Kitchen air" if that has a `temperature`. Rules say which objects they work on:

```json
{
  "all":     { "access": "use" },
  "heating": { "select": { "type": "homeassistant.Thermostat@1" }, "access": "ask" },
  "locks":   { "select": { "type": "DoorLock" }, "access": "none" },
  "office":  { "select": { "type": "Lamp", "labels": { "room": "office" } }, "access": "read" }
}
```

- `access` is `none`, `read`, `ask` (read, and ask a person before each change) or `use`. A `select` can have `object`, `type` and `labels`, and all that are given must fit.
- **The rule that says most about an object counts:** first one for the object itself, then one with a type, then the one with most labels. If two say as much, the strictest counts.
- **The chat app shows one choice for everything,** which for a new agent is `use`. An agent made in another way may do nothing from the start. Other rules are written in the Explorer for now.
- **The rules are checked by MiXion, not by the model.** A name or a text from a device could contain instructions that fool a model, but it still cannot do more than the rules allow.
- **Never allowed:** objects whose types have the tag `ai` or `system`, such as agents, conversations, model servers, flows, the Host and the hub, and nodes in flows. An agent could otherwise answer its own requests, change agents and their rules, or approve devices, plugins and permissions. This counts whoever asks, since a text from a device can fool a model without the person noticing. There are two exceptions: a flow that has been made a tool, which can only be used as that, and the tools that make flows (11.10).
- **Models send values of the wrong type,** such as `"True"`. What is clear is converted, and the rest is refused with an explanation that the model can use.
- **An answer never begins without the tools that the agent should have.** A model that lacks a tool may pretend that it used it. The chat app therefore also shows what was done, and not only what the model says about it.

**Files and commands** give an agent everything that MiXion's user account on the machine can do, including reading MiXion's keys. The folder is where it starts, and not a fence.

- **It asks each time.** A person can answer yes, no, or "always in this conversation", which counts for that kind of thing until the program restarts.
- **Only those with the permission `system` can say yes.** Others can use the agent, but a command waits for somebody who may allow it.
- **An agent can be trusted** with the call `trust`, which also needs `system`. It then does not ask, and can only be used by those with `system`. This is an out, `isTrusted`, and not a setting, so that it does not come along when a flow is copied. If the agent is changed, the trust ends.

**Asking people.** A request in `requests` has a title, a text, and the possible answers, or none if any text will do. While it waits, the state is `waiting`, for as long as it takes. The chat app shows it in the conversation and in the list. The manager has the event `needsPerson`, such as for a message to a phone, also for agents outside MiXion (14.10). In a flow nobody may be there, so an agent for flows should use rules without `ask`.

**Instructions and skills that agents share**

An agent is complete in itself, with its instructions typed on it. What several agents use is a file, and an object shows it:

| Type | File | What it is for |
|---|---|---|
| `Instructions@1` | `instructions/<name>.md` | its out `text` is linked to the in `instructions` of any number of agents |
| `Skill@1` | `skills/<name>/SKILL.md` | something an agent reads only when it needs it. It begins with a `description` that says when, and its folder can have other files, also programs. The format is the same as in Pi, Claude Code and GitHub Copilot |

- **The file is what counts.** It can be changed in MiXion or in any editor, and the object follows within a second. There is no other copy that could differ.
- **The server of the chat app has them** in its data folder, `plugins/chat`. Other folders with `instructions/` or `skills/` in them can be added in its settings, such as the `.claude` folder of a repository. They can only be read, unless the setting says that they may be changed too.
- **A harness can show skills of its own.** Those that Pi writes for itself are objects too, so that other agents can use them (14.9).
- **The call `save`** can be given the `version` that was read. It then fails if somebody has changed the file since.
- **Nothing is deleted.** The call `remove` moves the file to the folder `trash` in the data folder of its owner. Agents that were linked to instructions keep the latest text as their own.
- **Changing a skill needs the permission `code`,** since it can have programs, and an agent does what it says.
- **New ones** are made with `plugin-chat/files`, of the type `AgentFiles@1`, or by making the file.
- **A skill is used from the next question,** like what the agent may do. If one that was chosen is not there any more, this is shown among the messages, and the agent answers without it.
- **A skill can be read without asking,** also by an agent that may not use files. To run a program in it is a command like any other.
- The harness must run on the same machine as the files of the skill.

**In a flow**

- **A conversation is a node,** such as "Conversation with Basic", and keeps one conversation. Its agent is a node too, whose out `agent` is linked to the conversation, or one from the chat app, chosen as a setting.
- **A question** comes from an event with a `text`, such as from Text or Text box (11.4, 11.7). The out `answer`, or the event `answered`, goes on to the rest of the flow.
- **It may begin without an agent,** since the link gives it one a moment later. It then takes the definition.
- **It follows its agent.** Nobody is there to call `update`, so a change of the agent is used from the next question. The conversation goes on with what was said before.
- **"Ask an agent" has a new conversation for each question,** where the agent knows nothing from before. Its call `ask` takes a text, its out `answer` has the latest answer, and its event `answered` has the `question`, the answer as `text`, and the `session`. Questions wait for each other, at most 200, and the out `queued` shows them. They also go on after a restart. If one fails, the out `problem` says why, its conversation is kept, and the next one begins. While no harness is running, they wait. Each node has a queue of its own, and all conversations from one node are one group in the chat app. They are cleaned up like other old ones. Both the node and the manager belong to the server of the chat app.
- **"Tool for agents" makes the flow something that agents can do,** see below.
- **The chat app shows a conversation that is a node** with the others, marked "in a flow", and people can take part in it. The agents of flows are not listed there, since they are changed in the flow.
- **It is not cleaned up,** since it belongs to its node.

**A flow as a tool**

The operator `ai.Tool` has a `name` and a `description`, which the model reads. An agent that is asked about the weather can thus use the tool `flow_weather`, next to the four for MiXion's objects.

- **When an agent uses it,** the event `used` has the text that the agent wrote. The flow sends its result to the call `answer`, and the agent goes on with that text.
- **One at a time.** An answer does not tell which use it belongs to, so the others wait. Without an answer within `seconds`, which is 60 from the start, the agent is told that the flow did not answer. An answer that comes later than that could be taken for the next one, so `seconds` should be long enough.
- **The rules of the agent decide,** as for any object, with the type `Tool`. It needs `use`, or `ask`. To `read` is not enough, since a flow can do anything, also what the agent itself may not.
- **The tools are there while the flow runs,** also for programs outside MiXion (14.10).
- **Other plugins can offer tools too.** Any object that extends `Tool@1` is one. Its call `use` returns at once with an id, and the event `finished` with the same id has the `text` or the `problem`.

**The session manager**

- **`start`** takes an agent and a first question, perhaps with pictures, a level of thinking and whether to read aloud, and returns the session. If the question cannot be sent, no conversation is left behind. `sessions` has the title, agent, model, harness, state and last use of each.
- **What started a session is remembered:** a person, or a node in a flow. Nobody has to mark the recurring ones. All from the same node are one group, which the chat app shows as one line, such as "Should the heating be on? (212)".
- **Old sessions are removed** when they have not been used for `keepDays`, which is 30 from the start. 0 means never.
- **Never removed by itself:** a session with its in `keep` on, and one that is working or waiting for a person.

`rules` gives some of them another time, in the same way as in the Recorder:

```json
{
  "recurring": { "select": { "startedBy": "flow" }, "keepDays": 2 },
  "heating":   { "select": { "node": "plugin-flow/heating/ask" }, "keepDays": 14, "keepLast": 10 },
  "trials":    { "select": { "agent": "plugin-chat/test", "model": "qwen" }, "keepDays": 7 }
}
```

- A `select` can have `startedBy` (`person` or `flow`), `node`, `agent`, `model` (a model or a provider) and `harness`, and all that are given must fit.
- `keepLast` keeps that many of the newest in each group, even if they are older.
- If several rules fit, the longest time is used, so the questions about heating are kept for 14 days and not 2. `keepDays` of the manager is used only if no rule fits.
- **`remove`** uses the same `select` to clean up by hand. With `isTrial`, it only counts them.

### 14.9 Pi

The connector `pi` runs conversations with [Pi](https://pi.dev), a harness made by others. It is approved like any other plugin, and asks for `read` and `control` of everything, since the rules of each agent decide the rest. Pi runs in the connector's own process.

- **It has its own fixed version of Pi.** An update of Pi cannot change what the house does. A new version comes with a new version of MiXion, when it has been tested.
- **The agent's instructions replace Pi's own,** which are for writing programs. Pi is also told about the home, its folder and its configuration.
- **It asks** before it changes files, runs commands, or uses what an extension or an MCP server has added. It may read in its own folder, in its skills, in Pi's manual and in its configuration without asking, but not the files that can have keys.
- **Pi saves its own conversation,** so it goes on after a restart with all that it knew, and makes a long one shorter before the model's limit. It is removed together with the conversation in MiXion.
- **What it runs does not get MiXion's key.** The environment of commands does not have it. A command that somebody says yes to can still find it in the data folder.

**It is configured like any other Pi.** The connector has a folder with Pi's normal files, `plugins/pi/config` in the data folder: `settings.json`, `mcp.json`, `AGENTS.md`, `SYSTEM.md`, `extensions/`, `skills/`, `prompts/`. They count for all agents that use Pi. A setting can choose another folder, such as that of a Pi that somebody uses in a terminal. Without that, nothing from outside MiXion is used, so agents behave in the same way on every machine. The model always comes from the agent.

**It can extend itself.** When somebody asks for it, Pi reads its own manual and writes an extension, a skill or a setting, after somebody has said yes to each file. `pi install` in a command installs a package for this Pi.

- **The skills in its configuration are objects too,** such as `plugin-pi/skill-weather`. All of Pi's agents that may use files have them already, and others can be given them. They can be changed in MiXion, but only if the configuration is MiXion's own.
- **A change is used from the next question,** in all conversations. The files are looked at before each question, so this is also true when a person edits them.
- **A mistake is shown among the messages** and does not stop the conversation, so that Pi can repair it. The tool `pi_check_config` finds mistakes before they are used.
- **An extension runs in the connector, with everything that the machine's user may do.** To say yes to one is to trust it completely, in the same way as a plugin.
- **Questions from extensions** are shown in the chat as requests. What only makes sense in a terminal, such as colours and keys, is left out.
- **A folder that an agent works in can have files for Pi** in `.pi`. These are not used, since opening a folder is not the same as trusting the programs in it. `AGENTS.md` is read.

### 14.10 Agents outside MiXion

The connector `mcp` lets programs with an agent of their own, such as Claude Code or a Pi in a terminal, use the objects in MiXion. They connect with [MCP](https://modelcontextprotocol.io), and get the same four tools as our own agents, from the same code: find, read, set and call. The connector is approved like any other plugin, and asks for `read` and `control` of everything, since the rules of each program decide the rest.

**Each program is an object** of the type `OutsideAgent@1`. It is made in the chat app, under "Outside agents".

- **Its in `tools` has rules like those of an agent** (14.7). A new one may only read. A change is used from the next thing that the program does, without connecting again.
- **It can never use** agents, conversations, flows, the administration, or itself, like our own agents.
- **It has a token,** which the call `newToken` makes. It is shown once, with the text to paste into the program. Only a hash of it is saved. A new token replaces the one before and ends what was begun with it, and a removed object's token stops working.
- **It asks people** through its `requests`, where the rules say `ask`. The chat app shows them, and the manager tells about them with `needsPerson`. "Always" counts until MiXion restarts. Most programs give up after a minute without an answer, so they are told every 15 seconds that a person has not answered yet. If a program still gives up, nobody is asked any more, and nothing is done.
- **What it has done is in `uses`,** the latest 100, with the time and the result. Nobody has to trust what the program says about it. What was only read is forgotten before what was changed.

**Only programs on the same machine can connect,** at `http://127.0.0.1:7440/mcp`. A setting changes the port. The connector looks at the host and the origin of each request, so that a web page cannot use it, also if its name leads to this machine. From other machines it needs the certificates in 12.6.

**The connector remembers nothing between two requests,** except the tokens and what is shown on the objects. So a program goes on after a restart of MiXion, and both the older versions of MCP and the one from 2026-07-28 can be used.

Flows that are tools are listed too, while they run. All tools are always listed, also to a program that may only read, since many programs ask for the list only once. The answer then says what it may not do, and where a person can allow it.

**Later:** asking the program's own user, which MCP calls elicitation, instructions and skills as its prompts and resources, and login through the browser. Files and commands are not offered, since the programs have their own.
