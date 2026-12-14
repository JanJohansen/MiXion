# MiXion – AI (proposal)

This is the proposal for step 9A in [PLAN.md](PLAN.md). When a part has been agreed on and built, it moves to [DESIGN.md](DESIGN.md). In the end this file is deleted.

**Agreed on 2026-12-14:** everything in the table in section 1 is an object, a conversation is separate from the agent it uses, a changed definition is used by new conversations, the harnesses may use their own tools, local models come first, and the order in section 9. Also: instructions and skills are files that objects show and edit (section 4), the permission `system` with `ask` as the start (section 7), removal of old sessions with a time that can be changed (DESIGN 14.7), and model servers that start and stop by themselves (section 3). **Built:** the connector for Seppia, finding its program and models, starting and stopping it automatically, the plugin "Model servers" (DESIGN 14.8), and conversations without tools, with the session manager and the chat app. The rest is a proposal, and section 10 has the answers so far.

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

**Keys** are secret settings in a plugin, and never ports. Servers on the machine itself need none. A harness needs the key to use OpenRouter, so it goes through a small gateway in our plugin, which puts the key in. The harness gets a temporary token instead (DESIGN 14.8).

### Finding models automatically

Built for Seppia, and described in DESIGN 14.2 and 14.6. Still to come, with the plugin for other servers:

- servers that are running, at their usual ports: LM Studio 1234, Ollama 11434
- their models, from the server's own list. LM Studio also tells the longest conversation, and whether a model can see pictures and is loaded

### Starting and stopping automatically

Built for Seppia, and described in DESIGN 14.6. A session calls `prepare` before each question, and the chat app shows that it waits for the model. With the mode `off`, it says so, with a button that changes the mode.

### Subscriptions, which come later

- **GitHub Copilot:** its SDK uses the plan of whoever is logged in, and counts against that plan.
- **Claude:** the same, for your own use. Anthropic does not allow products for other people to offer login with claude.ai, so others who install MiXion may need a key. Using Claude's harness with models from others is not supported by Anthropic, and is left out.
- Flows that run by themselves should use a local model, since they could use up a subscription without anybody noticing.

**A Model is linked to an agent.** The agent's in `model` is a value: a provider, and the name of one of its models. It can be filled in on the agent, or linked from the out `choice` of a Model, which many agents can share. Instructions work in the same way, with their out `text`. An agent is therefore complete in itself, and the other objects are only needed by those who want to share something. Without a name, the provider's first model is used, which suits Seppia, since it has one.

## 4. Instructions and skills

**They are files, and the objects show them.** The data folder has `ai/instructions/<name>.md` and `ai/skills/<name>/SKILL.md`. Each file is one object, with its content in the out `text`.

- Edited in MiXion, the file is written. Edited in another editor, the object follows at once.
- More folders can be added in the settings, such as a Git repository. A skill can then be shared with Claude Code or Copilot outside MiXion, in the same format.
- `version` changes with the content, so that a session knows whether it is outdated.
- A text can also be linked from something else, such as a flow that adds who is at home.

**Skills can contain programs.** Changing one therefore needs the permission `code`.

## 5. Agents

Built with `harness`, `model` and `instructions`, and described in DESIGN 14.7. The rest is added when a harness can use it, which needs no new version of the type:

| In | Meaning |
|---|---|
| `skills` | any number |
| `tools` | any number |
| `ownTools` | whether it may use the harness's own tools, for files and commands (section 7) |
| `folder` | where it works with files |
| `effort` | how much it should think |
| `maxSteps` | how many requests to the model one question may lead to |

What only one harness can do is added by a type that extends it, such as `pi.Agent@1`.

## 6. Sessions

Built without tools, and described in DESIGN 14.7, with the session manager and its rules. Still to come:

- **Requests:** the out `requests` with what a session asks permission for, or asks about, and the call `reply`. The manager gets the event `needsPerson`, such as for a message to a phone.
- **Uses of tools** are shown among the messages.
- **The harness saves the conversation** in its own format, so that Pi, Copilot and Claude can go on with everything they know. `messages` is what people see.
- **`maxRunning`** on the manager: how many may work at the same time, for each model server.
- **In a flow,** a Session node keeps one conversation, which is built and described in DESIGN 14.7. Still to come is a way to start a new one for each question. Until then, a script can send an event with `agent` and `text` to the manager's call `start`.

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

`packages/agent` does what is the same for all: the ports, the queue, the messages, making the model ready and what happens after a restart. Later it also has the requests and our MCP server. A plugin for a harness translates the definition to what that harness understands, and reports what it does.

**How the objects relate to the parts of a harness:**

| In MiXion | Whose object | Basic | Pi | GitHub Copilot | Claude |
|---|---|---|---|---|---|
| Harness | the harness's plugin | our own code | `ModelRuntime`, in our process | `CopilotClient`, its own program | `query()`, its own program |
| Model provider | Seppia, and others | the address of the request | `registerProvider` | `provider` | `ANTHROPIC_BASE_URL` |
| Agent: model | the chat app's server | `model` in the request | `model` | `model` | `model` |
| Agent: instructions | the same | the first message | its resource loader | system message | `systemPrompt` |
| Skills | the same, later | none | `additionalSkillPaths` | `skillDirectories` | a local plugin |
| Our tools | the same, later | none | an MCP server | `mcpServers` | `mcpServers` |
| Session | the harness's plugin | `messages` | `SessionManager`, a file | `createSession`, `resumeSession` | a session, and `resume` |
| `send` | | a request | `session.prompt` | `session.send` | `query()` |
| Requests for permission | the same, later | none | an extension | `onPermissionRequest` | `canUseTool` |
| Session manager | the chat app's server | none | none | none | none |

The column for Basic has been tested with Seppia, in a browser: the objects were enough, and the chat app knows nothing about Basic or Seppia. The columns for Pi, Copilot and Claude are from the trials and from their documentation. Each is confirmed when its plugin is built.

**Basic is the smallest harness there can be.** It sends the conversation to the model and shows the answer, without tools or skills. It is there so that a simple conversation needs nothing to be downloaded, and it uses only what the others also get, so it shows whether these objects are enough.

The settings you have for these programs outside MiXion are not used, so that an agent behaves in the same way on every machine. The programs of Copilot and Claude are large, and are only downloaded when their plugins are approved.

## 9. Order of work

1. **Model servers and a simple conversation:**
   1. Seppia (built)
   2. finding models automatically, first for Seppia (built)
   3. starting and stopping Seppia automatically (built)
   4. a session without tools, with the harness Basic, and the session manager (built)
   5. a chat app (built)
   6. LM Studio, Ollama, OpenRouter and others with the same format, in one plugin, "Model servers", with a list of servers
2. **Pi,** with agents, instructions, skills, tools and requests.
3. **GitHub Copilot.**
4. **Claude.**

PLAN has what must be true before the step is done.

## 10. Questions

Answered on 2026-12-14:

1. `detect` finds values for settings, after the plugin has been approved.
2. A model server has the modes `off`, `auto` and `on`, with a time in minutes for `auto` (DESIGN 14.6).
3. There is one session manager for everything. Recurring sessions are grouped, and rules can clean up by what started a session, its agent or its model (DESIGN 14.7).
4. A simple conversation and the chat app come before more model servers, and are tested with Seppia.
5. The other model servers are one plugin, "Model servers", where each server is added with a name, an address and perhaps a key. LM Studio and Ollama are found automatically.

## 11. Sources

- Pi: [SDK](https://docs.pi.dev/latest/sdk.md), [models](https://docs.pi.dev/latest/models.md), [extensions](https://docs.pi.dev/latest/extensions.md)
- LM Studio: its list of models with details was read from `/api/v0/models` on the machine
- GitHub Copilot SDK: [own keys](https://docs.github.com/en/copilot/how-tos/copilot-sdk/auth/byok)
- Claude Agent SDK: [overview and terms](https://code.claude.com/docs/en/agent-sdk/overview), [approvals](https://code.claude.com/docs/en/agent-sdk/user-input)
