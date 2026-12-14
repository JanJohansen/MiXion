# MiXion – AI (proposal)

This is the proposal for step 9A in [PLAN.md](PLAN.md). When a part has been agreed on and built, it moves to [DESIGN.md](DESIGN.md). In the end this file is deleted.

**Agreed on 2026-12-14:** everything in the table in section 1 is an object, a conversation is separate from the agent it uses, a changed definition is used by new conversations, the harnesses may use their own tools, local models come first, and the order in section 9. Also: instructions and skills are files that objects show and edit (section 4), the permission `system` with `ask` as the start (section 7), removal of old sessions with a time that can be changed (section 6), and model servers that start and stop by themselves (section 3). **Built:** the connector for Seppia, and finding its program and models. The rest is a proposal, and section 10 has the answers so far.

## 1. The idea

A *harness* is a program that lets a model use tools until a job is done: Pi, GitHub Copilot or Claude. MiXion does not copy what they can do. It gives them models, instructions, skills and tools through what they already support, and shows what happens as ordinary objects.

| Object | What it is | Where it comes from |
|---|---|---|
| **Model provider** | answers requests to models, such as Seppia or OpenRouter | a plugin and its settings |
| **Harness** | runs conversations | a plugin |
| **Model** | a choice with a name, such as "local" or "smart" | created |
| **Instructions** | a text that tells an agent how to behave | created, or a file |
| **Skill** | a folder with `SKILL.md`, which is read when it is needed | created, or a folder |
| **Tools** | which devices an agent may read and change | created |
| **Agent** | a definition that combines the others | created |
| **Session** | one conversation with an agent | created by a flow, the chat app or a call |
| **Session manager** | lists all sessions, and cleans up | one, always there |

```
 Instructions ─┐
 Skill ────────┤
 Tools ────────┼─▶ Agent ─▶ Session ◀── chat app, flow, voice
 Model ────────┘              │
   │                          ▼
 Model provider ◀────────  Harness: Pi, Copilot or Claude
```

Since all of them are objects, they can be found, linked, edited and shown like everything else, and a flow with an agent can be shared like any other flow.

**Simple things stay simple.** An agent needs only a model and a text, and both can be typed on the agent itself. The other objects are for what several agents share.

## 2. What was tested

In Bun 1.4.2 on Windows:

| | Pi 1.10.0 | Copilot SDK 1.0.34 | Claude Agent SDK 0.3.346 |
|---|---|---|---|
| Uses the model server it is given | yes | yes, without a GitHub login | yes, without a Claude login |
| Uses our tools through MCP | yes | yes | yes |
| Waits 100 seconds for a person to approve a tool | yes | yes | yes |
| Uses a skill from a folder that we choose | yes | yes | not tested |
| Continues a conversation after a restart | yes | yes | not tested |
| Tested with | Qwen on Seppia | Qwen on Seppia | a model made for the test |
| Formats it can use | OpenAI and Anthropic | OpenAI, Azure and Anthropic | Anthropic only |
| Size of its program | none | 202 MB | 295 MB |

Not tested: logging in with a subscription, OpenRouter, LM Studio, Ollama and Linux.

**Two things that were learnt:**

- **An agent that lacks a tool may pretend.** When Pi had no connection to our tools but still had its own, Qwen wrote a file called `lamps.json` and answered that the lamp was on. A session must therefore not start unless its tools are connected, and the chat must show what was actually done.
- **Models send values of the wrong type,** such as `"True"` instead of `true`. Our tools must convert what is clear, and refuse the rest with an explanation that the model can use.

## 3. Models

**There are two kinds of providers:**

- **Servers with an address:** Seppia, LM Studio, Ollama, OpenRouter, or an account with a key. There can be as many as you like. Each shares `ModelProvider@1` (DESIGN 14.6).
- **The harness's own login:** a subscription with GitHub or Claude. It only works in that harness, so the harness itself shares the list of models.

A **Model** points to a provider and one of its models. Agents use "local" or "smart", so a new model is changed in one place, and a flow works on another system that uses the same names.

**Keys** are secret settings in a plugin, and never ports. Servers on the machine itself need none. A harness needs the key to use OpenRouter, so it goes through a small gateway in our plugin, which puts the key in. The harness gets a temporary token instead.

### Finding models automatically

Built for Seppia, and described in DESIGN 14.2 and 14.6. Still to come, with the plugin for other servers:

- servers that are running, at their usual ports: LM Studio 1234, Ollama 11434
- their models, from the server's own list. LM Studio also tells the longest conversation, and whether a model can see pictures and is loaded

### Starting and stopping automatically

A model server on the machine has a `mode`:

| Mode | Meaning |
|---|---|
| `off` | it never runs, also when somebody asks a question, so the graphics card is free |
| `auto` | it starts when somebody asks a question, and stops when it has not been used for a while |
| `on` | it always runs, and never stops by itself |

- **`auto` is the mode from the start.** The time before it stops is a setting in minutes, 30 from the start, and 0 means that it does not stop.
- **`mode` replaces `on`,** so `seppia.Server` is no longer a `Switchable`. A switch beside the mode could contradict it. This needs `seppia.Server@2`.
- `ModelProvider` gets a call, `prepare`, which returns when the server can answer. A session calls it before each question, and shows that it waits for the model.
- With `off`, the answer to a question is "Seppia has been turned off", with a button that changes the mode.
- It never stops by itself in the middle of an answer.

### Subscriptions, which come later

- **GitHub Copilot:** its SDK uses the plan of whoever is logged in, and counts against that plan.
- **Claude:** the same, for your own use. Anthropic does not allow products for other people to offer login with claude.ai, so others who install MiXion may need a key. Using Claude's harness with models from others is not supported by Anthropic, and is left out.
- Flows that run by themselves should use a local model, since they could use up a subscription without anybody noticing.

## 4. Instructions and skills

**They are files, and the objects show them.** The data folder has `ai/instructions/<name>.md` and `ai/skills/<name>/SKILL.md`. Each file is one object, with its content in the out `text`.

- Edited in MiXion, the file is written. Edited in another editor, the object follows at once.
- More folders can be added in the settings, such as a Git repository. A skill can then be shared with Claude Code or Copilot outside MiXion, in the same format.
- `version` changes with the content, so that a session knows whether it is outdated.
- A text can also be linked from something else, such as a flow that adds who is at home.

**Skills can contain programs.** Changing one therefore needs the permission `code`.

## 5. Agents

`Agent@1` is only a definition. It does nothing by itself, and works with any harness.

| In | Meaning |
|---|---|
| `harness` | which one runs it |
| `model` | a Model, or one chosen directly |
| `instructions` | any number of texts, and one typed on the agent |
| `skills` | any number |
| `tools` | any number |
| `ownTools` | whether it may use the harness's own tools, for files and commands (section 7) |
| `folder` | where it works with files |
| `effort` | how much it should think |
| `maxSteps` | how many requests to the model one question may lead to |

What only one harness can do is added by a type that extends it, such as `pi.Agent@1`.

## 6. Sessions

`Session@1` is one conversation. Any number can use the same agent.

| Outs | Meaning |
|---|---|
| `state` | `idle`, `working`, `waiting` (for a person) or `failed` |
| `answer` | the latest complete answer, easy to link to a display |
| `messages` | the latest 200 messages and uses of tools |
| `requests` | what it asks permission for, or asks about |
| `outdated` | its agent has been changed since it started |
| `usage` | tokens in this conversation |
| `problem` | why it failed |

| Calls | Meaning |
|---|---|
| `send` | a question. It returns at once, and the message waits if the session is working |
| `stop` | stops what it is doing |
| `reply` | answers something in `requests` |
| `update` | continues with the newest definition of the agent |

The events are `piece`, with a piece of an answer and where in the text it belongs, and `answered`.

- **A session keeps the definition it started with.** Otherwise its tools could change in the middle of a job.
- **The harness saves the conversation** in its own format, so it can continue after a restart. `messages` is what people see.
- **Several people can follow along,** also from the middle of an answer. This needs no streams.
- **In a flow,** a Session node keeps one conversation, or starts a new one for each question.
- **Everybody with `read` can see a conversation.**

### The session manager

`SessionManager@1` is one object for all harnesses, and a node like any other.

| | |
|---|---|
| **Ins**, all settings | `keepDays`: old sessions are removed after 30 days, and 0 means never. `rules`: other times for some of them. `maxRunning`: how many may work at the same time, for each model server |
| **Outs** | `sessions`: title, agent, model, harness, what started it, state, when it was last used, and whether it is kept. `running` and `waiting`: how many |
| **Calls** | `start` with an agent and a first question, `keep`, `remove` some or all that fit a `select`, and `cleanUp` |
| **Events** | `started`, `finished` and `needsPerson`, such as for a message to a phone |

- **A session that is marked with `keep` is never removed,** and neither is one that is working or waiting for a person.
- The chat app gets its list of conversations here.

**What started a session is remembered:** a person, or a node in a flow. Nobody has to mark the recurring ones. All sessions from the same node are one group, which the chat app shows as one line, such as "Should the heating be on? (212)".

**Rules decide how long sessions are kept,** in the same way as in the Recorder:

```json
{
  "recurring": { "select": { "startedBy": "flow" }, "keepDays": 2 },
  "heating":   { "select": { "node": "plugin-flow/heating/ask" }, "keepDays": 14, "keepLast": 10 },
  "trials":    { "select": { "agent": "my-test-agent", "model": "local" }, "keepDays": 7 }
}
```

- A `select` can have `startedBy`, `node`, `agent`, `model` and `harness`, and all that are given must fit.
- `keepLast` keeps that many of the newest in each group, even if they are older.
- If several rules fit, the longest time is used, so the questions about heating are kept for 14 days and not 2. `keepDays` of the manager is used only if no rule fits.
- **Cleaning up by hand** uses the same `select`, and shows how many will be removed before it does it.

## 7. What an agent may do

### In MiXion

MiXion is an MCP server, which all three harnesses can use without changes. An agent gets four tools: `find` objects, `read` values, `set` an in and make a `call`. One tool for each call of each device would be hundreds in a house with Home Assistant.

A **Tools** object says which devices they work on, with the same kind of rules as the Recorder:

```json
{
  "lights":  { "select": { "type": "Lamp@1", "labels": { "room": "office" } }, "access": "use" },
  "heating": { "select": { "type": "homeassistant.Thermostat@1" },              "access": "ask" },
  "climate": { "select": { "type": "TemperatureSensor@1" },                     "access": "read" }
}
```

With `ask`, a person must agree each time. A flow can also be a tool, with its own name and description.

- **Nothing is allowed from the start.**
- **The rules are checked by MiXion, not by the model.** A name or a text from a device could contain instructions that fool a model, but it still cannot do more than the rules allow.
- **The plugin's permissions are the outer limit,** and the hub checks them. If it has no `control` of locks, no rule can give it.
- **Never allowed:** agents, sessions, model providers, and everything that needs `admin` or `code`. An agent could otherwise approve its own requests.
- **Later, programs outside MiXion** such as your usual Claude Code could use the same MCP server.

### The harness's own tools

Files and commands may be used from the start, if the agent's `ownTools` says so: `off`, `ask` each time, or `on`.

- **With `on`, an agent can do everything that your user account on the machine can.** That includes reading MiXion's keys and settings, so the rules above no longer protect anything. `folder` is where it starts, and not a fence.
- **A new permission, `system`,** is prepared for this: "change files and run programs on the machine". It is needed to choose `ask` or `on`, and to use a session with such an agent. `admin` includes it, so nothing changes while there is only one administrator.
- **`ownTools` is `ask` from the start.** You can change it for each agent.

## 8. How a harness is added

`packages/agent` does what is the same for all: the ports, the messages, the MCP server, requests, and starting again after a restart. A plugin for a harness translates the definition to what that harness understands, and reports what it does.

| | Pi | GitHub Copilot | Claude |
|---|---|---|---|
| Runs as | a library in our process | its own program | its own program |
| Instructions, skills | through its SDK | through its SDK | through its SDK, and a local plugin |
| Our tools | MCP | MCP | MCP |
| Asking about its own tools | an extension | `onPermissionRequest` | `canUseTool` |

The settings you have for these programs outside MiXion are not used, so that an agent behaves in the same way on every machine. The programs of Copilot and Claude are large, and are only downloaded when their plugins are approved.

## 9. Order of work

1. **Model servers and a simple conversation:**
   1. Seppia (built)
   2. finding models automatically, first for Seppia (built)
   3. starting and stopping Seppia automatically
   4. LM Studio, Ollama, OpenRouter and others with the same format
   5. a session without tools, and the session manager
   6. a chat app
2. **Pi,** with agents, instructions, skills, tools and requests.
3. **GitHub Copilot.**
4. **Claude.**

PLAN has what must be true before the step is done.

## 10. Questions

Answered on 2026-12-14:

1. `detect` finds values for settings, after the plugin has been approved.
2. A model server has the modes `off`, `auto` and `on`, with a time in minutes for `auto` (section 3).
3. There is one session manager for everything. Recurring sessions are grouped, and rules can clean up by what started a session, its agent or its model (section 6).

## 11. Sources

- Pi: [SDK](https://docs.pi.dev/latest/sdk.md), [models](https://docs.pi.dev/latest/models.md), [extensions](https://docs.pi.dev/latest/extensions.md)
- LM Studio: its list of models with details was read from `/api/v0/models` on the machine
- GitHub Copilot SDK: [own keys](https://docs.github.com/en/copilot/how-tos/copilot-sdk/auth/byok)
- Claude Agent SDK: [overview and terms](https://code.claude.com/docs/en/agent-sdk/overview), [approvals](https://code.claude.com/docs/en/agent-sdk/user-input)
