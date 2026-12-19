# How to use MiXion

MiXion connects the devices at home, so that you can see and control them in a browser, make them work together, and ask an AI agent for help.

## Begin

1. Install [Bun](https://bun.sh), and get MiXion: `git clone https://github.com/JanJohansen/MiXion.git`
2. In the folder `MiXion`, run `bun install`, and then `bun mixion start`.
3. Open http://localhost:7400, and enter the **setup code** that the window with MiXion shows. This browser is now the administrator.
4. Open **Administration**, at the bottom left, and approve the plugins that you want. Some then need settings, such as an address. These are good to begin with:

| Plugin | What it gives |
|---|---|
| Home Assistant | the lamps, sensors and other devices that Home Assistant has |
| Cameras | video and sound straight from cameras |
| Seppia, or Model servers | the AI models that agents use, on this computer or somewhere else |
| Pi | agents that can do things, and not only answer |
| Speech on the processor | talking with agents, when its models have been installed in **Audio**, under "Models" |

Another browser must be approved in Administration, under **Devices**. The profile **User** can use everything, but not change dashboards, flows or agents. **Developer** can change them too. [TABLETS.md](TABLETS.md) tells how tablets and phones get in, and [LETSENCRYPT.md](LETSENCRYPT.md) how they can do it with a domain name.

## The apps

The icons are to the far left, or at the bottom on a phone.

| App | What it is for |
|---|---|
| Explorer | all devices and other things, with their values |
| Dashboards | pages with what you use every day |
| Flows | what happens by itself |
| Chat | conversations with agents |
| Recorder | what happened earlier |
| Audio | voices, and the models for speech |

**Settings,** at the bottom left, are only for the browser that you use: light or dark, the first app, the microphone and the speaker.

## Make a dashboard

1. In **Dashboards**, press "New dashboard" and give it a name.
2. Press "Add a tile", and choose a device, a graph, or a button or a text for flows.
3. Drag a tile to move it, and drag its corner to change its size. Press "Done".

**Scenes:** press "New group", choose the lamps, and save. Set the lamps as you like them, open the group again, write a name such as "Evening", and press "Save as it is now". The group can be a tile too.

## Make a flow

Use a computer, since flows are hard to draw on a phone.

1. In **Flows**, press "New flow" and give it a name.
2. Find devices and other nodes to the left, and press them to add them. For example a motion sensor, "Off delay" and a lamp.
3. Drag from a port on the right side of one node to a port on the left side of the next. Hold the mouse over a port to see what it is for.
4. Choose a node to change its settings to the right, such as how many seconds it waits.
5. Press **Deploy**. Nothing happens in the house before that.

If no node does what you need, "New function" and "New script" let you write one. There are flows to import in [examples/flows](../../examples/flows).

## Let an agent help

An agent is made in **Chat**, the first time that you open it, or with "New agent". It needs a model. To let it make things, the plugin Pi must be approved, and the agent needs this under "What it may do":

| To make | Choose |
|---|---|
| dashboards | "Read and change" at "Things in MiXion", or the one that asks before it changes something |
| flows and functions | the same, and "See them, and make drafts" at "Flows" |

Then write what you want in Chat:

- "Turn off the lamps in the kitchen"
- "Help me make a dashboard for the kitchen, with the lamps and a graph of the temperature"
- "Help me make a flow that turns on the hall lamp for two minutes when somebody walks by at night"
- "Help me make a function node that gives the average of two temperatures"

The agent shows a dashboard or a flow before it is used, and you answer yes or no. If it writes code, you read it and save it yourself. An agent can never do more than you may do, unless an administrator has given it permissions of its own. "Help me change this flow", to the right in Flows, begins such a conversation.

## Talk with MiXion

1. In **Settings**, choose "Use the microphone and the speaker of this browser". On other devices, this needs the certificate in [TABLETS.md](TABLETS.md).
2. **Hold the microphone** among the icons while you speak, and release it. The answer is shown and read aloud.

- A short press shows the latest answer again.
- "New conversation" begins a new one. This also happens by itself after 10 minutes.
- "Be silent" stops the voice, and "Open in Chat" shows the whole conversation.
- A dashboard can have a tile that does the same. Choose an agent as what the tile shows.

## Good to know

- **Take a backup** with `bun mixion backup`. `bun mixion restore <folder>` puts it back.
- **If the browser of the administrator is lost,** stop MiXion, and run `bun mixion start --setup` for a new code.
- **If an agent does not answer,** see in Administration that Pi and the model server are approved and run.
- **Conversations are removed** after 30 days without use. Choose "Keep" in those that you want to keep, or change it under "Clean up" in Chat.
