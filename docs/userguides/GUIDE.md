# How to use MiXion

MiXion connects the devices at home, so that you can see and control them in a browser, make them work together, and ask an AI agent for help. [How MiXion fits together](../OVERVIEW.md) explains objects, inputs, outputs, links and the other terms that this guide uses.

## Begin

1. Install [Bun](https://bun.sh), and get MiXion: `git clone https://github.com/JanJohansen/MiXion.git`
2. In the folder `MiXion`, run `bun install`, and then `bun mixion start`.
3. Open http://localhost:7400, and enter the **setup code** that the window with MiXion shows. This browser is now the administrator.
4. Open **Administration**, at the bottom left, and approve the plugins that you want. Some then need settings, such as an address. Press a plugin to see its settings and what it contains. These are good to begin with:

| Plugin | What it gives |
|---|---|
| Home Assistant | the lamps, sensors and other devices that Home Assistant has |
| Cameras | video and audio straight from cameras |
| Seppia, or Model providers | the AI models that agents use, on this computer or somewhere else |
| Pi | agents that can use tools, and not only answer |
| Speech on the processor | talking with agents |

[MODELS.md](MODELS.md) tells how to choose models for agents and for speech.

Another browser must be approved in Administration, under **Clients**. The profile **User** can use everything, but not change dashboards, flows or agents. **Developer** can change them too. To let tablets and phones in, press "Let other devices in" under **System**. [TABLETS.md](TABLETS.md) tells the rest.

## The apps

The icons are to the far left, or at the bottom on a phone.

| App | What it is for |
|---|---|
| Explorer | all objects, such as lamps and sensors, with their values |
| Dashboards | pages with what you use every day |
| Flows | what happens by itself |
| Chat | sessions with agents |
| Recorder | what happened earlier |
| Audio | voices, and the audio models |

**Settings,** at the bottom left, are only for the browser that you use: light or dark, the first app, the microphone and the speaker. Ctrl+B hides the side bar. **Ctrl+K** finds an app, an object or a page in Administration by its name.

## Make a dashboard

1. In **Dashboards**, press "New dashboard" and give it a name. If there is one already, press the pencil first. "New dashboard" and the groups are then to the left.
2. Press "Add a tile", and choose an object, a graph, or a button or a text for flows.
3. Drag a tile to move it, and drag its corner to change its size. Press "Done".

**Scenes:** press the pencil and "New group", choose the lamps, and save. Set the lamps as you like them, open the group again, write a name such as "Evening", and press "Save as it is now". The group can be a tile too. Choose "Show each device in the tile" in the group to change its lamps one by one there, and make the tile higher if you want to see them all.

**A lamp** is turned on and off by pressing its name. Its slider also turns it on, and 0 turns it off.

**On a wall:** the arrows at the top right hide the apps, so that only the dashboard is shown. A green dot tells that MiXion is connected. Press the arrows again to bring the apps back. If you place the tiles freely, hide the side bar with Ctrl+B while you do it. Otherwise there is empty room at the right when the side bar is gone.

**A camera** fills its tile. Press the picture to see all of it.

**Panels:** a tile can be "A panel with other tiles", such as one for all lamps. Drag tiles into it while you change the dashboard. Press its name to open or close it. Each browser remembers which are open.

**Together with flows:** a tile can be "A button for flows" or "A text from a flow". Find the dashboard among the objects in Flows, and link it there.

## Make a flow

Use a computer, since flows are hard to draw on a phone.

1. In **Flows**, press "New flow" and give it a name.
2. Find devices and other nodes to the left, and press them to add them. For example a motion sensor, "Off delay" and a lamp.
3. Drag from an output on the right side of one node to an input on the left side of the next. While you drag, the inputs that fit are filled with the colour of the output, and the others fade. Hold the mouse over a port to see what it is for.
4. Choose a node to change its settings to the right, such as how many seconds it waits.
5. Press **Deploy**. Nothing happens in the house before that.

**What a link does** depends on the output that it begins at. Each kind has a symbol and a colour:

| Output | Symbol | Line | What the link does |
|---|---|---|---|
| **State,** a value that stays until it is replaced, such as a temperature | blue circle | thin | The input follows the value. |
| **Event,** which happens once, such as a press on a button | orange diamond | dashed | The event makes a call, such as `toggle` of a lamp, or sets an input once. |
| **Stream,** which goes on, such as audio from a microphone | green bar | thick | The input receives each value, and nothing is kept. |
| **Call output,** which needs a result from another node, such as `run` of the node Tool | purple square | double | The call is made, and the result comes back. A call output has only one link. |

- **An input with a tip** on its left side accepts events. A purple input is a call. An input that is a circle without a tip combines several states, such as the input of And.
- **If two ports cannot be linked,** the editor tells why, and what to do instead. [How MiXion fits together](../OVERVIEW.md#links-how-one-object-affects-another) has the whole list.
- **A node shows the values of its states.** Put the mouse over a port to see what the port is for, its type, and the whole value. A port with a large value shows "…" until then.
- **A stale value** is the last one that was known, such as when a sensor has lost its connection. The node Fallback can replace it.

If no node does what you need, "New function" and "New script" let you write one. A function computes its outputs each time an input changes. A script can also remember, wait, send events, handle calls and return their results, and make calls through a call output.

- **Folders:** drag a flow into a folder in the list. Drag the corner of a node to change its size.
- **A flow can be a tool for your agents,** such as one that tells the temperature outside. Add the node Tool, and write its name and what it is for. Link its call output `run` to what gives the answer, such as `send` of the node Text, and link its event `used` to what should happen besides, such as a lamp that turns off. [An example](../../examples/flows/temperature-for-an-agent.json) can be imported. The agent needs "Read and change" at "Access rules", or the one that asks first.
- **A shared value,** such as "House mode", can be used in many flows, and on dashboards. Press "New shared value". The latest change counts.
- **Flows to import** are in [examples/flows](../../examples/flows), such as [one that talks with an agent](../../examples/flows/talk-with-an-agent.json).
- **A flow may do what the one who deployed it may do.** Administration shows them under "Flows and agents", and can end that.
- **An agent in a flow waits until somebody answers its questions,** so give it rules that do not ask.

## Let an agent help

An agent is made in **Chat**, the first time that you open it, or with "New agent". It needs a model. To let it make dashboards and flows, the plugin Pi must be approved, and the agent needs this under "What it may do":

| To make | Choose |
|---|---|
| dashboards | "Read and change" at "Access rules", or the one that asks before it changes something |
| flows and functions | the same, and "See them, and make drafts" at "Flows" |

Then write what you want in Chat:

- "Turn off the lamps in the kitchen"
- "Help me make a dashboard for the kitchen, with the lamps and a graph of the temperature"
- "Help me make a flow that turns on the hall lamp for two minutes when somebody walks by at night"
- "Help me make a function that gives the average of two temperatures"

The agent shows a dashboard or a flow before it is used, and you answer yes or no. If it writes code, you read it and save it yourself. An agent can never do more than you may do, unless an administrator has given it permissions of its own. "Help me change this flow", to the right in Flows, begins such a session.

**In Chat,** there are also buttons to read all answers aloud, to send pictures, and to choose how much the model thinks. The last two are only there if the model can.

**At the top of a session** you can choose another agent, which answers from your next message, and how long the session is kept. A long session shows the latest messages first, and "Show earlier entries" gets more.

**An MCP client** is a program outside MiXion that uses the objects in it, such as Claude Code. Approve "MCP clients", choose "New MCP client" in Chat, and paste the text that it shows into the program. It may only read, until you give it more.

## Talk with MiXion

Install the audio models first, see [MODELS.md](MODELS.md).

1. In **Settings**, choose "Use the microphone and the speaker of this browser". On other devices, this needs the certificate in [TABLETS.md](TABLETS.md).
2. **Hold the microphone** among the icons while you speak, and release it. The answer is shown and read aloud.

- A short press shows the latest answer again.
- "New session" begins a new one. This also happens by itself after 10 minutes.
- "Be silent" stops the voice, and "Open in Chat" shows the whole session.
- A dashboard can have a tile that does the same. Choose an agent as what the tile shows.
- **In Flows,** a browser is among the objects while MiXion is open in it, and after this has been turned on. Another address of MiXion, such as `localhost` instead of a name, counts as another browser.

## Good to know

- **Take a backup** with `bun mixion backup`. `bun mixion restore <folder>` puts it back.
- **If the browser of the administrator is lost,** stop MiXion, and run `bun mixion start --setup` for a new code.
- **If an agent does not answer,** see in Administration that Pi and the model provider are approved and run.
- **Sessions are removed** after 30 days without use. Choose another time, or "Always kept", at the top of a session that you want to keep, or change the usual time under "Clean up" in Chat. A session from a flow stays when its node is removed, and is then removed like the others.
