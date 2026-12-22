# How MiXion fits together

This page describes the parts of MiXion, how they relate, and which term is used for each. The UI, the documents and the code use the same terms. The [vocabulary](#vocabulary) at the end defines each term once. [DESIGN.md](DESIGN.md) has the details of each part, and the [guide](userguides/GUIDE.md) tells how to use MiXion.

**Some of what this page describes is not built yet.** The terms were agreed on 2026-12-22, and [REFACTORING.md](REFACTORING.md) tells how they are carried out:

| Section | What is not built yet | Step |
|---|---|---|
| [Object UI](#object-ui) | Property editors and the shared code editor | 7 |

## The framework

A **type** defines what an object can do. An **object** is instantiated from a type, and is owned by one client. A **node** visually represents an object in a flow. A **link** connects two ports, so that one object can affect another.

![Each relation with its quantities. A plugin can run as zero or one client. One client owns any number of objects. Clients offer types. One type defines any number of objects and ports. A flow contains any number of nodes and links. Any number of nodes represent one object. A link connects two ports.](drawings/framework.svg)

The number at each end tells how many there can be, and \* means any number. For example, one client owns any number of objects, and each object is owned by exactly one client.

- The same object can be represented by several nodes, in one flow or in several.
- A link can also exist without a flow, since the hub stores links between any two objects.
- A client **offers** a type when it promises to create objects of that type on request. Placing the node type Delay in a flow uses such an offer.

## Plugins

A **plugin** is an installable package that extends MiXion. A plugin can have any of the four parts below, and does not need to have all of them. A plugin with a collection of node types, such as Logic, has only that part.

| Part of the plugin | What it provides | Where the code runs | Which client it belongs to |
|---|---|---|---|
| Background program `server` | Objects, and offers to create objects. Home Assistant provides lamps in this way. | In a process of its own, on the server | Its own |
| Node types `nodeTypes` | New node types for flows, with the code that runs their objects. | In the flow server | The flow server |
| Object UI `controls` | A dedicated look for objects of its types, such as a graph or a dial. The flow editor, the Explorer and dashboards show it. | In the browser | The browser |
| Web app `web` | Pages of its own, such as the Explorer or Chat. | In the browser | The browser |

If a plugin has a background program, the Host always starts that program in a process of its own, and the program connects to the hub as a **client**. The program never runs inside the hub. A plugin without a background program has no client of its own: its node types run inside the flow server, and its pages run in the browser.

A plugin that connects MiXion to another system is called a **connector**. A plugin with pages of its own is called an **app**.

## State, event, stream

These are the three ways in which information behaves over time.

- A **state** holds a value until the value is replaced. A temperature is a state. A state can also be without a value, if it has not been set yet.
- An **event** is momentary, and can carry values. A press on a button is an event, which is over as soon as it has happened.
- A **stream** is continuous, and delivers a sequence of values. Audio from a microphone is a stream. One value of an audio or video stream is called a **frame**, and an audio frame holds a short series of samples.

A **value** is the information itself, such as `21.5` or `true`. We use “value” for the content in all cases, and do not use “data” as a term.

**A JSON object is also one value.** An output with a JSON object holds a state, and the whole JSON object is the value of that state. The value type is `struct` if the fields are fixed, and `map` if the keys vary. We say “struct” or “map” and not “object”, since an object is something else in MiXion.

![A client that subscribes late gets the current value at once, no earlier events, and only the later values of a stream.](drawings/state-event-stream.svg)

|  | What it can carry | Is its history available? |
|---|---|---|
| State | One value of any value type: `boolean`, `number`, `string`, `enum`, `struct`, `list`, `map`, `ref` and so on. | Yes, if the Recorder or the owner of the object keeps it. |
| Event | Any number of named values, or none. | Yes, if the Recorder or the owner of the object keeps it. |
| Stream | A sequence of values of one stream type: `audio`, `video`, `text`, `records` or `bytes`. | Only for `records`, if the Recorder keeps them. |

## Stale values

A value is **stale** when MiXion no longer knows that the value is current. The value itself is kept, and is not set to `null`. Stale is a separate flag beside the value of a state.

| Condition | Value | Stale flag | Meaning |
|---|---|---|---|
| Current | the latest value | false | The owner of the object reports this value now. |
| Stale | the last known value | true | The value was correct earlier, and may be wrong now. |
| Not set | `null` | false, or true if the owner is gone | No value is known. |

**A state output becomes stale when:**

- the client that owns the object goes offline
- the owner marks the value itself, since its own source no longer answers
- the hub has restored a saved output after a restart, and the owner has not set the output yet
- the output belongs to a function or another node type that computes, and an input that it uses is stale

**The flag is used in these ways:**

- The flag follows the value through links, so an input that follows a stale output is stale too.
- The node type Fallback replaces a value that has been stale or not set for a chosen time.
- The node types Collect and Graph, and shared values, do not use stale values. The Recorder stores a gap for the period.
- The Explorer marks the value as “stale”, and a dashboard does the same.

Events and streams cannot be stale, since they have no current value.

## Ports: inputs and outputs

A **port** is a named connection point on an object. Each port has a **direction** and a **kind**. The direction is input or output. The kind is state, stream, event or call. We always say both words when the difference matters, such as “state input” or “event output”.

![State, stream and call have inputs and outputs. Event has only outputs.](drawings/ports.svg)

**The shape shows what fits.** A link can be made between two ports with the same shape. An input with a pointed tip on its left side also accepts events, since the tip is half of the diamond that is the event symbol. A state input that combines several outputs, such as the input of And, does not accept events, and is a plain circle.

### Port symbols in the flow editor

An input has the shape and the colour of its kind, with a tip if the input also accepts events. The colour changes while a link is drawn, and when the input is linked.

#### 1. Not linked

Each symbol is an outline in the colour of its kind.

![A node with an event output, and a node with four inputs. Each symbol is an outline.](drawings/symbols-not-linked.svg)

#### 2. While a link is drawn

Every compatible input takes the colour of the output that the link starts from, also if the input has links already. Other inputs fade.

![A link is drawn from an event output. The state input and the call input are filled with the colour of the event. The combining state input and the stream input are faded.](drawings/symbols-drawing.svg)

#### 3. Linked

A linked input is filled, and has the colour of its link.

![The linked inputs are filled with the colour of their links. The combining state input is not linked, and is an outline.](drawings/symbols-linked.svg)

**“Combining”** is a state input that takes the values of several state outputs. Such an input does not accept events, and has no tip.

**An input with links of different kinds** keeps the colour of its own kind. A state input can follow a state output and also be set by event outputs, for example, and no single link colour would then be right.

| Port | In the code |
|---|---|
| State input | `ins`, with a value type |
| State output | `outs`, with a value type |
| Stream input | `ins`, with a stream type |
| Stream output | `outs`, with a stream type |
| Event output | `events` |
| Call input | `calls` |
| Call output | `callers` |

**Why there is no event input:** a call input without a result does the same thing. The lamp has `toggle`, which an event, a program and a button on the screen can all use. With event inputs as well, everybody who writes a type would have to choose between two ways to do the same, and a program would not be told if the event was refused.

- **A state input keeps the value of an event.** When an event output is linked to a state input, the value of the event becomes the state of the input. The event is then over, but the input keeps the value until something else sets the input.
- **A state input and a state output can have the same name.** The input is the requested state, and the output is the actual state. If a lamp has lost its power, `ins.on` can be true while `outs.on` is false.

## Links: how one object affects another

A link goes from an output to an input. Five combinations are valid. All inputs in the drawing are linked, so each input has the colour of its link.

![State output to state input: The input follows the output. Event output to state input: The event sets the input once. Event output to call input: The event makes the call. Call output to call input: The output makes the call, and gets the result. Stream output to stream input: The input receives each value.](drawings/links.svg)

A state input can follow only one state output, since two outputs could disagree. Some inputs are made to combine several, such as the input of And. Any number of event outputs can be linked to the same state input or call input. A call output is linked to exactly one call input, since two calls would give two results. A call input can be linked to any number of call outputs.

The other combinations are refused. This is why, and what to do instead:

| Refused link | Why the link is refused | What to do instead |
|---|---|---|
| State output → call input | A call happens at a certain moment. A state has no such moment, since it just holds. | Put the node On change between them. On change sends an event each time the state gets a new value. |
| Stream output → state input | A stream has no current value that the input could hold. This is also true for inputs that accept every type of value, such as the input of Log. | Use a state or an event of the same object, if there is one. A harness has the stream `writing`, and also the event `answered`. |
| Stream output → call input | A call happens at a certain moment, and a stream goes on. | Use an event of the same object, if there is one. |
| State or event output → stream input | The input expects a continuous sequence of values, and gets a single value. | Use a call, if there is one. Text to speech has the call `say` for a complete text. |
| Event output with no value, or with several → state input | The input needs exactly one value to hold. | Put the node Send between them. Send holds the value that the input should get. |
| Event output → state input that combines several outputs | Such an input compares states that all hold at the same time. An event is already over. | Use an output that holds the state, such as the output of Timer, or a call, if there is one. |
| Call output → state input or stream input | A call output needs something that performs the call and returns a result. An input only receives a value. | Use a call of the same object, if there is one. |
| Two ports whose value types differ, such as `number` and `boolean` | The input could not use the value. | Put a node between them that gives the right type, such as Convert or Compare. |

## Events and calls are not a pair

A state output is linked to a state input, and a stream output to a stream input. Events and calls are different, since they are two separate ideas that a link can combine.

![An event goes to any number of receivers, and nothing comes back. A call goes from one caller to one object, and the result comes back to the caller.](drawings/events-and-calls.svg)

**The caller can be a program, a harness, a control on the screen, a call output or an event link.** All of them get the result, except the event link: when an event is linked to a call, the hub makes the call, and **discards the result**. If the call fails, the link shows the problem. The link works like this callback:

`button.on("single", () => { lamp.toggle(); });`

An object that has something to tell a flow after a call therefore uses an event or an output for it. A harness has the call `send`, and sends the event `answered` when the answer is complete.

**A call output is the port with which an object is a caller.** The port says “I need to call something, and I need the result”, and a link decides which call that is. The node type Tool has the call output `run`: when an agent uses the tool, `run` calls what it is linked to, and the agent gets the result. Several agents can use the tool at once, since each call has a result of its own.

**A call has a time limit,** which is 30 seconds unless the type with the call input defines another. The caller gets an error if the limit is exceeded, if the call fails, or if the call output has no link.

## Nodes and node types

A **node** represents an object in a flow. The node is not the object itself, since one object can be represented by several nodes.

| The node represents | What happens to the object when the node is removed | Examples |
|---|---|---|
| An existing object | The object stays. | Lamp, camera, shared value, dashboard |
| An object that was created for the flow | The object is removed. | And, Delay, Send, Agent, Harness, Speech to text, functions and scripts |

A **node type** is a type in the palette. When a node type is placed in a flow, MiXion creates both the node and the object that the node represents. A node type is built in, comes with a plugin, or is written in the flow editor as a **function** or a **script**.

The flow server runs the objects of most node types. Others are run by the client that offers the type, such as Speech to text by the app Audio. This makes no difference to the person who draws the flow, so there is no separate term for it.

### Functions and scripts

A **function** is stateless: its outputs are computed from the current values of its inputs. A **script** is stateful: the script runs for as long as its node, and can keep variables, use timers, send events, handle calls, and make calls through its call outputs. A script can do much more than a function, but the author must also handle more.

|  | Function | Script |
|---|---|---|
| When the code runs | Each time an input changes | Once, when the node starts. After that, the script reacts to inputs and calls. |
| Ports | State inputs and state outputs | The same, and also event outputs, call inputs and call outputs |
| Memory and timers | No | Yes, until the node restarts |
| An input has no value, or a stale one | MiXion handles it: the outputs have no value, or are marked as stale. | The author must handle a missing value. A script can see that an input is stale, but cannot mark its own outputs as stale. |
| Can be tried before it is saved | Yes, with chosen input values | No, since a script runs for as long as its node |
| Suits | Dew point from temperature and humidity | Light in the hall that turns off two minutes after the last movement |

The same task shows the difference. This function doubles a number:

`return { output: ins.input * 2 };`

This script looks the same, but gives 0 when the input loses its value, since `null * 2` is 0 in JavaScript. It also shows a stale value as if the value were current:

`ins.input.onChange((input) => outs.output.set(input * 2));`

Built-in node types have the same two forms: Compare only computes, and Delay runs.

## Object UI

A plugin can provide UI for each of its types. The **object UI** of a type has two parts, and both are optional. If a part is missing, MiXion shows its standard UI, which it generates from the ports of the type.

| Part | Purpose | Where it is shown |
|---|---|---|
| Object view | Shows and operates the live object. The code calls it `body`. | In the node in the flow editor, in the Explorer and on dashboards |
| Property editor | Edits the settings of the object. | In the right pane of the flow editor, and in the Explorer |

**The rules for property editors:**

- **One for each type.** A plugin registers a property editor for a type in `defineControls`, next to `body`.
- **Combined with the standard form.** The property editor declares which settings it handles. The standard form shows the other settings, and the editor for inputs and outputs of functions and scripts is a standard part that can be reused.
- **Any UI library.** The property editor gets an empty DOM element, as `body` does. The SDK provides a helper that mounts a Vue component in the element.
- **No direct access to the object.** The property editor reads and changes settings through an interface. In the flow editor, a change goes to the draft and is used after a deploy, and the object may not exist yet. In the Explorer, a change is made on the live object at once.
- **The same permissions.** The hub checks `edit` and `code` as it does for the standard form.

**The code editor** is a component that property editors use. Monaco is several megabytes, and the UI of a plugin is bundled into one file with everything that it imports. If each plugin brought Monaco, the browser would load several copies. The Host therefore serves one shared code editor, which is loaded when a property editor needs it. A plugin adds only what is specific to its language, such as a language server for Python.

## AI agents

A language model only answers one model request at a time, and remembers nothing between them. Three kinds of objects are therefore needed around the model:

- An **agent** is an object that contains configuration: a language model, instructions, a harness type, skills and access rules. An agent does nothing by itself.
- A **session** is an object that stores the messages, the tool calls and the other entries of the work with an agent, so that the work can continue later. A session is only a log: the entries are in a file of any size, and the object refers to that file. A session has no calls, and does nothing by itself.
- A **harness** is an object that does the work for one session. The harness builds the context from the agent and the session, sends model requests, enforces the access rules, performs the tool calls, and adds each step to the session.

The terms “agent definition” and “agent instance” are not used. The configuration is the agent, and what runs is the harness.

A **harness type**, such as Basic or Pi, is offered by a plugin. Pi is a program made by others, so its plugin has a **harness wrapper**: the code that connects Pi to MiXion, translates between Pi and the session, and enforces the access rules.

### How the parts are related

This is a class diagram. Each box is a kind of thing, each arrow is a relation that is read in the direction of the arrow, and the numbers show how many there can be at each end.

![Class diagram. Any number of agents use any number of skills. Each agent selects one harness type and one model. One harness type defines any number of harnesses. Any number of harnesses use one agent. At most one harness reads a session, and adds entries through the session manager. One session manager owns any number of sessions. Any number of sessions refer to one agent. Harnesses send model requests to one model. One model provider provides any number of models.](drawings/agents.svg)

- **A session has at most one harness at a time,** and none while nobody works with it.
- **The session manager owns the sessions.** Only the owner of an object can set its outputs, so a harness adds an entry with a call to the session manager, such as `append`. The session manager also creates, lists and removes sessions.
- **All harness types use the same type `Session`.** A session can therefore continue with another harness type.

### The ports of a harness

A person, a flow or a program works with a session through its harness. In a flow, the node is therefore a harness, and not a session.

| Port | Kind | Purpose |
|---|---|---|
| `agent`, `session` | State inputs | The agent and the session that the harness uses. |
| `send` | Call input | Takes a message, and begins a turn. |
| `stop` | Call input | Stops the turn. |
| `reply` | Call input | Answers an approval request or a question. |
| `writing` | Stream output | Delivers the text of the answer while the model writes it. |
| `answered` | Event output | Reports the complete answer. |
| `status` | State output | Holds `idle`, `loading`, `working`, `waiting` or `error`. |
| `error` | State output | Holds the text that explains the error, and has a value exactly when `status` is `error`. |

**The status belongs to the harness and not to the session.** If the harness goes offline, its status becomes stale. A status in the session would still be `working`, since the session manager is online.

### A turn and the agent loop

A **message** is what a person, a flow or a program sends to a harness. A **turn** is the work from that message until the answer is complete. During a turn, the harness repeats the steps below, which is called the **agent loop**. This is a data flow diagram, where the arrows show what is sent.

![The harness builds the context from the agent and the session. Instructions become the system prompt, skills are listed by name and description, access rules decide the tool definitions, and the entries of the session are included. The harness sends the context to the model in a model request. The model responds with an answer or tool calls. The harness performs the tool calls, adds the results to the session and sends the next model request.](drawings/agent-loop.svg)

1. The harness builds the context from the agent and the session, and sends the context to the model in a **model request**.
2. The model responds with an answer, or with one or more **tool calls**. A tool call has the name of a tool and its arguments. The model performs nothing itself.
3. If the response has tool calls, the harness checks the access rules, and performs the tool calls that are allowed.
4. The harness adds the results to the session, and sends the next model request with the results in the context. The loop ends when the response has no tool calls.

The harness type Basic has neither tools nor skills, and Pi does everything in the drawing. When a session no longer fits in the context window of the model, Pi replaces the oldest messages in the context by a summary.

**A change of an agent applies from the next turn,** in all sessions that refer to the agent. This is true for the language model, the instructions, the skills, the access rules and the harness type. A session keeps no copy of the configuration that it follows.

### What the context contains

| Part of the context | Comes from | What the model gets |
|---|---|---|
| System prompt | The instructions of the agent | The whole text: the role, the persona and the rules of behaviour. The harness can add texts of its own, such as how to use MiXion. |
| Skills | The skills of the agent | Only the name and the description of each skill. The model reads the text of a skill with a tool when a task needs it. |
| Tool definitions | The access rules of the agent, and the descriptions of the ports | The name, the description and the arguments of each tool. The access rules themselves are not sent, since the harness enforces them. |
| Messages | The session | The messages, the answers, the tool calls and their results. |

### The entries of a session

A session is a list of JSON entries. The field name tells what the entry contains, for example:

`{ "message": { "text": "Turn off the light in the kitchen" } }`

Other examples are `systemPrompt`, `answer`, `toolCall`, `toolResult`, `approvalRequest`, `reply` and `error`. [DESIGN 14.7](design/agents.md) has them all. The schema is deliberately open, so that it can be extended later, and the harness or the harness wrapper interprets the entries. An entry with a system prompt records what was sent to the model. The harness still takes the current instructions from the agent.

### Tools

A **tool** is a named action that the model can request. A **tool call** is one such request, with arguments. The model reaches the objects through four general tools, so an object needs no special type for this:

| Tool | What it does |
|---|---|
| `mixion_find` | Finds objects by words, such as the name of a room |
| `mixion_read` | Reads the state of an object, and the descriptions of its ports |
| `mixion_set` | Sets a state input |
| `mixion_call` | Makes a call |

A tool for each call of each object would give hundreds of tools in the context.

The **access rules** of the agent list what is allowed. An access rule applies to one object, or to several that are chosen by their type and labels, such as all lamps in the kitchen. The access is `none`, `read`, `ask` or `use`, and is for the whole object. `ask` and `use` include reading. **One rule decides for each object:** a rule for the object itself comes before a rule for its type, which comes before a rule for all objects.

- **Some objects are never allowed,** whatever the access rules say: agents, sessions, harnesses, the hub, the Host and other objects with the tag `ai` or `system`. A model could otherwise approve its own requests, or change its own access rules.
- **A flow can provide a tool** through a node of the type `Tool`. Its call output `run` gets the result from the flow.

### Approval requests and questions: a human in the loop

A harness sometimes needs a person before it can continue. The usual name for this is *human-in-the-loop*. There are two kinds, and neither is a model request, which goes from the harness to the model.

- In an **approval request**, the harness asks a person to allow a tool call. This happens when the access is `ask`, when the model wants to run a command or change files, and when the model wants to deploy a flow, change a dashboard, or save a function or a script.
- In a **question**, the harness asks a person for information. An extension of Pi can do this.

1. The harness adds the approval request or the question to the session, and its status becomes `waiting`.
2. Chat shows the entry with its possible answers, such as “Yes”, “Always in this session” and “No”.
3. The person answers. Chat makes the call `reply` of the harness, which adds the answer to the session and continues. If the answer is “No”, the model is told that the tool call was refused.

Some approval requests can only be answered by a person with a certain permission: `system` for commands and files, and `code` for functions and scripts.

### The same terms elsewhere

| Term | Source |
|---|---|
| Harness | [LangChain](https://www.langchain.com/blog/the-anatomy-of-an-agent-harness): “Agent = Model + Harness”. [Microsoft](https://learn.microsoft.com/en-us/agent-framework/agents/harness): the harness “drives model and tool calls, manages conversation state and context, applies approval policies”. |
| Agent | [Claude Managed Agents](https://platform.claude.com/docs/en/managed-agents/overview): an agent is “the model, system prompt, tools, MCP servers, and skills”. MiXion uses the word in the same way. LangChain uses it for the model and the harness together. |
| Session | [Anthropic](https://www.anthropic.com/engineering/managed-agents): the session is “the append-only log of everything that happened”, and the harness is “the loop that calls Claude and routes Claude’s tool calls”. |
| Context | [Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents): “the set of tokens included when sampling from a large-language model”, such as system instructions, tools and message history. |

### MCP: other programs can use MiXion

MiXion can be used by AI programs that are not part of MiXion, such as Claude Code, through the **Model Context Protocol (MCP)**. The connector `mcp` is the **MCP server**, and the other program is the **MCP client**. Only programs on the same computer can connect.

Each MCP client is represented by an object, with a token and access rules of its own. The object also has approval requests, so a person is asked in the same way as for a harness. The type of the object is `McpClient`.

## Audio and video

The example flow “Talk with an agent” uses state, events and streams at once. The audio station of the browser is one node in the flow. The node is drawn twice here, to show the path of the audio from left to right.

![Audio streams from the audio station to Speech to text. The event transcribed makes the call send of the harness. The stream writing goes to Text to speech, whose audio goes to the audio station. The event speechStarted makes the call stop of both. The harness input agent follows the output of the agent.](drawings/audio.svg)

| Term | Definition |
|---|---|
| Audio source | An object with an audio output, such as a microphone. |
| Audio sink | An object with an audio input, such as a speaker. |
| Audio station | An object that is both an audio source and an audio sink. Each browser can be one. |
| Speech to text | A node type that receives audio, and sends the event `transcribed` with the text. |
| Text to speech | A node type that receives text, and delivers audio. |
| Speech-to-text model, Text-to-speech model | An object that performs the conversion for the node types above, such as Parakeet or OmniVoice. If no model is chosen, the model with the highest priority that is ready is used. |
| Noise suppression model | An object that removes noise from the sample of a voice. |
| Voice | An object that defines how speech sounds. A voice has a sample, the text of that sample, and settings for each text-to-speech model. |
| Video source | An object with a video output, such as a camera. A camera with audio is also an audio source. |
| Video player | A node type that shows video in the browser and plays the audio that belongs to it. |

**The kind of model is always named.** Talking with an agent uses three: a speech-to-text model, a language model and a text-to-speech model. The two for speech are objects. A language model is not an object, but an entry in the list of its model provider, since one provider can have hundreds of models. A model provider can serve models of any kind.

## Vocabulary

The last column has the names in the code, where they are shorter than the term.

| Term | Definition | In the code |
|---|---|---|
| Access rules | The part of an agent or an MCP client that decides which objects may be read or used, and when a person must approve. | `accessRules` |
| Agent | An object that contains configuration: a language model, instructions, a harness type, skills and access rules. |  |
| Agent loop | What a harness does during a turn: model request, tool calls and results, repeated until the model gives an answer. |  |
| App | A plugin with pages of its own. |  |
| Approval request | What a harness or an MCP client adds when a person must allow a tool call (human-in-the-loop). | `requests` |
| Audio sink | An object with an audio input, such as a speaker. |  |
| Audio source | An object with an audio output, such as a microphone. |  |
| Audio station | An object that is both an audio source and an audio sink, such as a browser. |  |
| Call | A port that performs something once when a caller asks for it. A call can take arguments, and returns a result to the caller. | `calls` |
| Call output | A port with which an object calls another object, and gets the result. A link decides which call. | `callers` |
| Caller | Whoever makes a call: a program, a harness, a control, an event link, or an object with a call output. | `callers` |
| Client | A program or a browser that is connected to the hub, with an identity and permissions. | `client` |
| Connector | A plugin that connects MiXion to another system. |  |
| Context | Everything that the harness sends to the model in one model request: system prompt, skill descriptions, tool definitions and messages. |  |
| Control | An element on the screen that a person uses, such as a slider. |  |
| Dashboard | A page with tiles that show and set objects. |  |
| Description | A text that tells what a type, an object or a port is for. People and models read it. | `description` |
| Device | A physical thing at home, such as a lamp. A device is usually represented by one or more objects. |  |
| Event | Something momentary that an object reports, with any number of values. Also the port that reports it. | `events` |
| Flow | A saved set of nodes and links that perform a task together. |  |
| Frame | One value of an audio or video stream. An audio frame holds a short series of samples. In the protocol, each value of any stream is sent in a frame of its own. |  |
| Function | A node type, written in the flow editor, that computes its outputs each time an input changes. |  |
| Harness | An object that does the work for one session. A harness builds the context, sends model requests, enforces the access rules, performs tool calls, and adds entries to the session. |  |
| Harness type | The type of a harness, such as Basic or Pi. A plugin offers it, and an agent selects it. |  |
| Harness wrapper | The code in a plugin that connects a program made by others, such as Pi, to MiXion as a harness. |  |
| History | Earlier values or events of a port, stored by the Recorder or by the owner of the object. |  |
| Host | The program that installs, starts and stops plugins, and serves their pages. |  |
| Hub | The program that all clients connect to. The hub stores links and permissions, and sends values, events, streams and calls between clients. |  |
| Input | A port into an object: a state input, a stream input or a call input. | `ins`, `calls` |
| Instructions | The text of an agent that becomes the system prompt, including the role and the persona. |  |
| Label | A name and a value that belong to an object, such as `room: kitchen`. |  |
| Language model | A model that answers model requests with text or tool calls. A language model is an entry in the list of its model provider, and not an object. | `languageModel` |
| Link | A lasting connection between two ports, stored by the hub. |  |
| MCP client | A program outside MiXion that uses objects through the Model Context Protocol. The connector `mcp` is the MCP server. | `McpClient` |
| Message | What a person, a flow or a program sends to a harness to begin a turn. |  |
| Model provider | An object that represents a server with models of any kind. |  |
| Model request | What a harness sends to a model provider to get one response from a language model. |  |
| Node | The representation of an object in a flow. |  |
| Node type | A type in the palette. When it is placed in a flow, MiXion creates a node and the object that the node represents. | `nodeTypes` |
| Noise suppression model | An object that removes noise from the sample of a voice. | `NoiseSuppressionModel` |
| Object | A live instance of a type, owned by one client. |  |
| Object UI | The UI that a plugin provides for a type: an object view and a property editor. | `controls` |
| Object view | The part of the object UI that shows and operates a live object. | `body` |
| Offer | A client’s promise to create objects of a type on request. |  |
| Output | A port out of an object: a state output, a stream output, an event output or a call output. | `outs`, `events`, `callers` |
| Plugin | An installable package that extends MiXion. A plugin can have a background program, node types, object UI and a web app. |  |
| Port | A named connection point on an object. A port has a direction, input or output, and a kind: state, stream, event or call. |  |
| Port type | What an input or an output can carry: a value type or a stream type. |  |
| Property editor | The UI where the settings of an object are edited. MiXion has a standard one, and a plugin can provide its own. |  |
| Question | What a harness adds to the session when it needs information from a person (human-in-the-loop). | `requests` |
| Recorder | The app that stores the history of chosen ports. |  |
| Scene | A saved combination of settings for a group of objects. |  |
| Script | A node type, written in the flow editor, that runs for as long as its node, and can remember, wait and react. |  |
| Session | An object that stores the messages, the tool calls and the other entries of the work with an agent, so that the work can continue later. A session is only a log, and its object refers to the file with the entries. |  |
| Session manager | The object that owns the sessions. It creates them, adds entries to them, lists them, and removes the old ones. |  |
| Setting | An input that a person usually fills in, and that is seldom linked. |  |
| Shared value | An object with one value that flows, dashboards and harnesses can share. |  |
| Skill | A text, perhaps with programs, that the model reads when a task needs it. |  |
| Speech to text | A node type that receives audio, and sends an event with the text. |  |
| Speech-to-text model | An object that converts speech to text, used by Speech to text. |  |
| Stale | A flag on a state, which tells that the value is the last known one and may no longer be correct. |  |
| State | What an input or an output holds: a value that stays until the value is replaced. The state of an object is all of these values together. |  |
| Status | A state output that tells the operational condition of an object as one of a few words, such as `idle` or `error`. | `status` |
| Stream | A continuous sequence of values that are not kept. |  |
| Tag | A word that belongs to a type. Most tags are for searching. Some tags are reserved, and affect what MiXion does, see [DESIGN 4.6](design/types.md). |  |
| Text to speech | A node type that receives text, and delivers audio. |  |
| Text-to-speech model | An object that converts text to speech, used by Text to speech. |  |
| Tool | A named action that the model can request, such as the call input of an object. |  |
| Tool call | One request from the model to use a tool, with arguments. The harness performs it. |  |
| Turn | The work of a harness from a message until the answer is complete. |  |
| Type | A named and versioned definition of what an object can do, such as `Lamp@1`. |  |
| User | A person with permissions of their own. |  |
| Value | The content of a state, an event or a stream, such as `21.5`, a whole JSON object or a frame. |  |
| Video player | A node type that shows video in the browser and plays its audio. | `video.VideoPlayer` |
| Video source | An object with a video output, such as a camera. | `VideoSource` |
| Voice | An object that defines how speech sounds. |  |
