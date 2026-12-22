# Proposal: agents, sessions and harnesses

**Status: not agreed, and nothing of it is built.** This is the design for step 5 of [REFACTORING.md](../REFACTORING.md), written on 2026-12-22. [OVERVIEW.md](../OVERVIEW.md#ai-agents) has the model that was agreed: an agent is configuration, a session is a log, and a harness does the work. This page tells how that is built. When it is agreed, it replaces the parts of [agents.md](agents.md) about sessions (14.7), Pi's own copy (14.9) and AskAgent, and this file is removed.

The [questions](#questions) are at the end.

## The answers in short

| What the design had to answer | Proposal |
|---|---|
| Who may add entries? | Only the client that owns the harness of the session. The session manager checks it for each entry. |
| Who creates and removes a harness? | The session manager creates one when somebody wants to send a message, and removes it after 30 minutes without use. In a flow, the harness is a node, and the flow server creates it. |
| What happens to `Harness@1`? | Its object represents the work with one session. What it tells today about the program moves to the harness type. |
| How does Pi get its copy? | Pi keeps no copy in files of its own. The harness wrapper gives Pi the entries of the session when the harness begins. |
| What do all entries have in common? | An `id`, a `time`, the `turn` that they belong to, and one field that tells what the entry contains. |
| What else does a session have today? | Settings stay on the session. The queue, the requests and the status move to the harness. Pictures move to the session manager. |
| What is converted? | Sessions, flows with a session as a node, agents, approvals and exported flows. |

## The objects

| Type | What it is | Owner |
|---|---|---|
| `Agent@1` | The configuration. | The server of Chat, or the flow server for a node |
| `Session@1` | The log, and a few settings. | The session manager, which is in the server of Chat |
| `SessionManager@1` | Owns the sessions: creates them, adds entries, lists them and removes the old ones. | The server of Chat |
| `Harness@1` | The parent type of all harness types. | |
| `basic.Harness@1`, `pi.Harness@1` | A harness type. Each object is the work with one session. | The plugin that offers the type |

### Agent

- **The input `harness` becomes `harnessType`,** a text such as `pi.Harness`. Today it refers to an object, which will no longer exist.
- **Without a `harnessType`,** the session manager chooses the first that fits, as today.
- **The other inputs stay.** A change applies from the next turn, in all sessions of the agent.

### Harness type

A harness type is a type that extends `Harness@1` and is offered by a plugin, so the list of harness types is the list of such offers.

Today, the output `usesTools` tells whether a harness can use tools. An offer has no outputs, so the type gets **the tag `tools`** instead. The tag becomes the fifth reserved one.

### Session

| Port | Kind | Purpose |
|---|---|---|
| `agent` | State input | The agent that answers. Another one can be chosen, and applies from the next turn. |
| `keep`, `thinking`, `readAloud` | State inputs | As today. |
| `startedBy` | State output | The person or the node that started the session. It is an input today, so others can change it. |
| `harness` | State output | The harness that works with the session now, or `null`. |
| `lastUsed`, `usage` | State outputs | As today. |
| `entry` | Event output | Reports each new entry. Its history has the earlier ones. |

**A session has no calls.** The title is the name of the object, and the session manager changes it.

**Reading a session** uses the history that every event output can have (6.4): `session.events.entry.follow({ last: 200 })` gives the latest 200 entries and then each new one. Chat reads earlier entries when somebody scrolls up, which is not possible today, since only 200 messages are kept.

### Harness

| Port | Kind | Purpose |
|---|---|---|
| `agent`, `session` | State inputs | What the harness uses. Without an `agent`, it uses that of the session. Without a `session`, it begins a new one. |
| `send`, `stop`, `reply`, `retry` | Call inputs | As those of a session today. |
| `status`, `error` | State outputs | `idle`, `loading`, `working`, `waiting` or `error`, and the text that explains the error. |
| `answer` | State output | The latest complete answer, easy to link to a display. |
| `currentSession` | State output | The session that the harness works with, also when it has begun one itself. |
| `partial` | State output | The answer that is being written, saved about once a second. |
| `queued` | State output | The messages that wait for their turn, with their pictures. |
| `requests` | State output | The approval requests and questions that wait for a person. An MCP client has the same output. |
| `speed` | State output | Tokens per second in the latest answer. |
| `writing` | Stream output | The text of the answer, while the model writes it. |
| `part` | Event output | A part of the answer or of what the model thinks, with the `id` that the entry will get. |
| `answered` | Event output | The complete answer. |

**These disappear:** `definition`, `outdated` and `update`, since a change of the agent always applies from the next turn, and `messages` and `uses`, since they are entries.

## The session manager

| Call | Who uses it | What it does |
|---|---|---|
| `start` | Chat, the button on every page, AskAgent | Creates a session, gets a harness, sends the first message, and returns both ids. |
| `open` | Chat | Returns the harness of a session. If there is none, it creates one first. |
| `claim` | A harness | Takes a session, or a new one, for this harness. |
| `append` | A harness | Adds entries to the session that it has claimed. |
| `read` | A harness | Returns the entries in pages, with what only the harness type needs. |
| `picture` | Chat, a harness | Returns a picture, by its name. |
| `rename`, `remove`, `cleanUp` | Chat | As today. `rename` takes the id of the session. |

### One harness for each session

1. **Every harness begins with `claim`,** also one that is a node in a flow. The session manager checks that the client that calls owns the harness object, and that no other harness has the session. It then sets the output `harness` of the session.
2. **Two browsers find the same harness,** since both ask with `open`, and the session manager handles one call at a time.
3. **The session is free again** when the harness object has been removed. If a plugin is restarted, its harness comes back and keeps the session. If the plugin stays away for more than a minute, `open` may create another harness, and the first one is removed when it returns.
4. **A harness that the session manager has created is removed after 30 minutes without use.** It must be idle, with nothing in its queue. "Always in this session" is then forgotten, and the person is asked again. Today it is forgotten when the plugin restarts.
5. **When the agent gets another harness type,** the session manager replaces the harness before the next message. The new one reads the same session.

### Who may add entries

`append` and `read` are only for the client that owns the harness of the session. The hub tells the session manager which client calls, and a client cannot pretend to be another one. A browser, a flow, an MCP client or a model can therefore not add an approval that nobody has given, also not with `use` of everything.

**What this does not prevent:** a plugin with a harness type can write anything into the sessions that its own harnesses work with. That is also true today, and approving a plugin means trusting it.

## The entries

An entry is one line of JSON. It has these fields, and exactly one of those in the next table:

| Field | Meaning |
|---|---|
| `id` | Given by the harness, and used once in a session. |
| `time` | Given by the session manager. Each entry gets a time of its own, at least a millisecond after the one before, since the history keeps only one value for each millisecond. |
| `turn` | The `id` of the message that began the turn. |

| Field | Contains |
|---|---|
| `message` | `text`, the names of the `pictures`, and `by`, the one who sent it. This is new, and useful when several people write in one session. |
| `answer` | `text`, `thinking`, `model`, and `isStopped` if it was not completed. |
| `toolCall` | `tool`, `arguments`, and `title`, which is the text that people see. |
| `toolResult` | `toolCall`, the id of the entry that it belongs to, `text`, and `isError`. The whole text is stored, and not the first 1000 characters as today. |
| `approvalRequest`, `question` | `title`, `text` and `options`. |
| `reply` | `request`, `answer`, and `by`. A person can thus see later who allowed what. |
| `systemPrompt` | What was sent to the model, when it differs from the one before. |
| `summary` | `text`, and `firstKept`, the first entry that is still sent whole. |
| `retry` | `message`. What came after this message is no longer in the context, but stays in the log. |
| `usage` | `input`, `output` and `seconds`. |
| `error` | The text that explains why the turn failed. |

- **Entries are only added, and never changed.** This is why an answer that is being written is not an entry yet, but the output `partial` of the harness.
- **An unknown field is allowed.** Chat shows an entry that it does not know as one line with the name of the field.
- **OVERVIEW.md has `{ "user": "…" }` as its example.** It would become `{ "message": { "text": "…" } }`, since "message" is the term.

### What only one harness type needs

Pi saves more than the fields above, such as signatures of what the model thought, and data from extensions. An entry can therefore have the field `data`, with the harness type and anything that it needs: `{ "pi.Harness": { … } }`.

- Other harness types ignore it, and use the common fields.
- Only `read` returns it. The event `entry` leaves it out, so browsers do not receive it.
- Some text is stored twice, in the common fields and in `data`. Both are written in the same line, so they cannot differ.

## Pi

**Tried on 2026-12-22** with Pi 1.10.0, which MiXion uses: `SessionManager.inMemory` takes entries that somebody else has stored. A session with a retry, a summary and an edited message gave exactly the same context after it had been written as JSON and read again.

1. **When a harness begins,** the wrapper reads the entries, and gives them to Pi. An entry with `data` for Pi is used as it is. The others, such as those from Basic, are made from the common fields.
2. **After each message and tool result,** the wrapper reads what Pi has added since, and calls `append`. Pi has the event `entry_appended`, but it is not sent for messages, so the wrapper compares the number of entries.
3. **Pictures** are inside Pi's own entries. The wrapper replaces each with its name before it calls `append`, and puts it back when it reads.
4. **The folder with Pi's own copies,** in the data folder of the connector, is no longer used after the conversion.

If `append` fails, such as while Chat's server restarts, the harness waits and tries again before the next model request. A tool is thus never used without being in the log for long.

## What is stored, and where

The session manager has a folder for each session in its data folder: `plugins/chat/sessions/<key>/`, with `session.json` (title, agent and settings), `entries.jsonl` and `pictures/`. To remove a session is to remove its folder.

**Why not in the hub,** as today:

- **Size.** The hub refuses a value above 1 MB, and an object with more than 4 MB. Whole tool results do not fit.
- **Writing.** The hub saves an object by writing all of its values again. A line at the end of a file costs the same however long the session is.
- **Number.** The hub saves at most 1000 objects for each client. Today that is 1000 sessions for each harness. With one owner for all sessions, it would be 1000 in all, and an `AskAgent` that asks every half hour makes 1440 in 30 days.

A backup includes the folder, since it copies the data folders of plugins.

**The hub still saves a harness,** with its `queued` and `partial`. After a restart, the harness adds what was written as an `answer` with `isStopped`, and gets the status `error`, as a session does today.

## In a flow

- **The node is a harness,** such as "Basic" or "Pi" in the palette. The ports that flows use have the same names as before: `agent`, `send`, `stop`, `writing`, `answer` and `answered`.
- **It begins a session of its own,** and keeps it. A session can also be chosen in its setting `session`.
- **The node decides the harness type,** so `harnessType` of its agent is not used.
- **When the node is removed,** its session stays, and is removed as other old ones. Today it is removed together with the node.
- **`AskAgent` keeps its ports.** It uses `start`, and follows the harness.

## The conversion

`bun mixion convert` does it, in the same way as on 2026-12-22 (13.7): with a backup, on a copy, and with `--try`.

| Stored today | Becomes |
|---|---|
| A session with Pi | Entries from Pi's own file, which is complete. The title and the settings come from the hub. |
| A session with Basic | Entries from `messages`, which has the latest 200 |
| A node with a session in a flow | A node with a harness. Links to `state` and `problem` become `status` and `error`. The report tells about links to ports that disappear, such as `messages`. |
| `harness` of an agent | `harnessType` |
| Approvals of `basic.Session` and `pi.Session` | Those of `basic.Harness` and `pi.Harness`, so that no plugin must be approved again |
| Exported flows | Version 3, with the same changes |

As in step 2, the types stay at version 1, since everything is converted at once and nobody else has made a harness.

## The order of the work

Each step passes the full check, but MiXion cannot be used at home between the first and the last. `bun run dev` must therefore not run with the real data folder meanwhile.

1. The types, and the session manager with its files, `claim`, `append` and `read`.
2. The harness in `packages/agent`, from today's `runner.ts`, and Basic.
3. Pi.
4. Chat, the button on every page, and the tile on dashboards.
5. Flows, AskAgent and the examples.
6. The conversion, tried on a backup.
7. The guide, and the measurements with a real model.

**New tests:** an entry from a client that does not own the harness is refused, two calls of `open` at once give one harness, a restart in the middle of a turn, a session that goes from Pi to Basic and back, a change of the agent between two turns, and a session that is longer than 1 MB.

## Questions

1. **Should the entries of a session be stored in files of the session manager, and not in the hub?** Suggested: yes, for the three reasons under "What is stored, and where".
2. **Should a harness that the session manager has created be removed after 30 minutes without use?** The next message creates a new one, and only "Always in this session" is forgotten. Suggested: yes.
3. **Should a session stay when its node is removed from a flow?** It is then removed as other old sessions, after 30 days from the start. Suggested: yes, since a log is what somebody may want to read afterwards.
4. **Should all existing sessions be converted?** Pi's sessions need the most work, since two stores become one. The other choice is to begin without old sessions, and convert only flows, agents and approvals. Suggested: convert them, unless you have none that you want to keep.
5. **Should the tag `tools` on a harness type tell that it can use tools?** It would be the fifth reserved tag, after `ai`, `system`, `delay` and `start`. Suggested: yes.
6. **Should a message show who sent it, and a reply who gave it?** It is stored with the session, and everybody who may read the session can see it. Suggested: yes.
