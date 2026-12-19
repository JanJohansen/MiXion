# MiXion – AI (proposal)

**This is history.** What was built is in the [design](../DESIGN.md), and what was not is in the [plan](../PLAN.md).

This is the proposal for step 9A in [PLAN.md](../PLAN.md). When a part has been agreed on and built, it moves to [DESIGN.md](../DESIGN.md). In the end this file is deleted.

**Agreed on 2026-12-14:** everything in the table in section 1 is an object, a conversation is separate from the agent it uses, a changed definition is used by new conversations, the harnesses may use their own tools, local models come first, and the order in section 9. Also: instructions and skills are files that objects show and edit (section 4), the permission `system` with `ask` as the start (section 7), removal of old sessions with a time that can be changed (DESIGN 14.7), and model servers that start and stop by themselves (section 3). **Built:** the connector for Seppia, finding its program and models, starting and stopping it automatically, the plugin "Model servers" (DESIGN 14.8), and conversations without tools, with the session manager and the chat app. Also Pi, with tools and requests (DESIGN 14.7 and 14.9), and instructions and skills as files with objects (DESIGN 14.7). **Decided on 2026-12-15:** the MCP server comes next, and GitHub Copilot and Claude come later. **Built on 2026-12-15:** the MCP server, the node "Ask an agent", and flows as tools. What is left here is for later, and section 10 has the answers.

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

Built, and described in DESIGN 14.7. Still to come:

- **Linking skills in a flow.** An agent in a flow has them as a setting.
- **Renaming.** Today, a new one is made, or the file is renamed, which makes it another object.
- **A harness on another machine** cannot read the files of a skill.

## 5. Agents

Built with `harness`, `model`, `instructions`, `tools`, `ownTools`, `folder` and `skills`, and described in DESIGN 14.7. The rest is added when a harness can use it, which needs no new version of the type:

| In | Meaning |
|---|---|
| `effort` | how much it should think |
| `maxSteps` | how many requests to the model one question may lead to |

What only one harness can do is added by a type that extends it, such as `pi.Agent@1`.

## 6. Sessions

Built, and described in DESIGN 14.7, with requests, uses of tools, the session manager and its rules. Still to come:

- **A limit** on how many may work at the same time, for each model server. The questions from one node wait for each other already.

## 7. What an agent may do

Rules for MiXion's objects, the harness's own tools, requests and the permission `system` are built, and described in DESIGN 14.7. The rest is still to come:

- **A Tools object** with rules that several agents share, linked to the in `tools`.
- **More choices in the chat app,** such as other rules for some rooms or types.

### An MCP server for any agent

Built on 2026-12-15, and described in DESIGN 14.10. Any agent can connect to it, such as your usual Claude Code or Pi, also from outside MiXion.

Pi does not need the server, since it gets the tools directly, and can therefore never start without them.

## 8. How a harness is added

`packages/agent` does what is the same for all: the ports, the queue, the messages, making the model ready and what happens after a restart. It also has the requests, and the tools for MiXion's objects. A plugin for a harness translates the definition to what that harness understands, and reports what it does.

**How the objects relate to the parts of a harness:**

| In MiXion | Whose object | Basic | Pi | GitHub Copilot | Claude |
|---|---|---|---|---|---|
| Harness | the harness's plugin | our own code | `ModelRuntime`, in our process | `CopilotClient`, its own program | `query()`, its own program |
| Model provider | Seppia, and others | the address of the request | `registerProvider` | `provider` | `ANTHROPIC_BASE_URL` |
| Agent: model | the chat app's server | `model` in the request | `model` | `model` | `model` |
| Agent: instructions | the same | the first message | its resource loader | system message | `systemPrompt` |
| Skills | the chat app's server, and Pi's own | none | `additionalSkillPaths`, and its configuration folder | `skillDirectories` | a local plugin |
| Our tools | the same | none | `customTools` | `mcpServers` | `mcpServers` |
| Session | the harness's plugin | `messages` | `SessionManager`, a file | `createSession`, `resumeSession` | a session, and `resume` |
| `send` | | a request | `session.prompt` | `session.send` | `query()` |
| Requests for permission | the same | none | an extension | `onPermissionRequest` | `canUseTool` |
| Session manager | the chat app's server | none | none | none | none |

The column for Basic has been tested with Seppia, and the one for Pi with Qwen on Seppia, in a browser: the objects were enough, and the chat app knows nothing about Basic, Pi or Seppia. The columns for Copilot and Claude are from the trials and from their documentation. Each is confirmed when its plugin is built.

**Basic is the smallest harness there can be.** It sends the conversation to the model and shows the answer, without tools or skills. It is there so that a simple conversation needs nothing to be downloaded, and it uses only what the others also get, so it shows whether these objects are enough.

Each harness is configured with its own normal files, in a folder that belongs to MiXion. The settings you have for these programs outside MiXion are not used unless you choose their folder, so that an agent behaves in the same way on every machine. The programs of Copilot and Claude are large, and are only downloaded when their plugins are approved.

## 9. Order of work

1. **Model servers and a simple conversation:**
   1. Seppia (built)
   2. finding models automatically, first for Seppia (built)
   3. starting and stopping Seppia automatically (built)
   4. a session without tools, with the harness Basic, and the session manager (built)
   5. a chat app (built)
   6. LM Studio, Ollama, OpenRouter and others with the same format, in one plugin, "Model servers", with a list of servers
2. **Pi,** with tools and requests, and instructions and skills as files with objects (built).
3. **An MCP server** that any agent can connect to (built).

Later: GitHub Copilot, and then Claude.

PLAN has what must be true before the step is done.

## 10. Questions

Answered on 2026-12-14:

1. `detect` finds values for settings, after the plugin has been approved.
2. A model server has the modes `off`, `auto` and `on`, with a time in minutes for `auto` (DESIGN 14.6).
3. There is one session manager for everything. Recurring sessions are grouped, and rules can clean up by what started a session, its agent or its model (DESIGN 14.7).
4. A simple conversation and the chat app come before more model servers, and are tested with Seppia.
5. The other model servers are one plugin, "Model servers", where each server is added with a name, an address and perhaps a key. LM Studio and Ollama are found automatically.

6. Pi has a fixed version in its plugin. It may read and control MiXion's objects, but asks before it uses files or commands. Each agent has a folder of its own.
7. Pi is configured in its normal way, and can extend itself. An MCP server for any agent comes later (section 7).

Answered on 2026-12-15:

8. Removed instructions and skills are moved to a trash folder.
9. Files in folders that somebody adds can only be read, unless that is allowed for the folder.
10. Skills that Pi makes for itself are objects too, so that other agents can use them.
11. The MCP server comes before GitHub Copilot and Claude, which come later.

12. A new program outside MiXion may only read, until it is given more.
13. Each program has a token, which is pasted into its settings. There is no login through the browser.
14. Only programs on the same machine can connect, until there are certificates.
15. When a program needs a yes, it is asked for in the chat app, and the event `needsPerson` is sent.
16. "Ask an agent" makes a new conversation for each question, and all from one node are one group. Questions wait for each other, and there is no other limit for now.
17. No access, read, or read and change is enough for now. More detailed rules may come later.
18. A flow can be a tool, with one text in and one text out. An agent needs to be allowed to use it.
19. The text of an answer is also a stream while it is written, so that it can be read aloud.

## 11. Sources

- Pi: [SDK](https://docs.pi.dev/latest/sdk.md), [models](https://docs.pi.dev/latest/models.md), [extensions](https://docs.pi.dev/latest/extensions.md)
- LM Studio: its list of models with details was read from `/api/v0/models` on the machine
- GitHub Copilot SDK: [own keys](https://docs.github.com/en/copilot/how-tos/copilot-sdk/auth/byok)
- Claude Agent SDK: [overview and terms](https://code.claude.com/docs/en/agent-sdk/overview), [approvals](https://code.claude.com/docs/en/agent-sdk/user-input)
