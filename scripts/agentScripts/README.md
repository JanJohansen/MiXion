# Agent scripts

Browser tests that an AI agent, or a person, uses to try MiXion as a whole. They are not a part of `bun run check`, since they take minutes and need a browser.

```
cd scripts/agentScripts
bun install
node run.mjs look talk voice:chat,flow     copies the repository, and runs some tests, or parts of them
```

`run.mjs` runs them one after the other, and on 6 threads, so that the computer can be used meanwhile. It shows what is wrong, and saves the rest in `out-<name>.txt`. To do the same by hand:

```
node copy.mjs            copies the repository, with what is not committed
node pi.mjs              a test
```

**They work in a copy,** in `mixion-agent-scripts` in the temporary folder, with data of their own and the ports 7494 to 7499. MiXion can therefore be in use meanwhile. Run `copy.mjs` again after each change. `AGENT_SCRIPTS_PLACE` chooses another folder. Pictures are saved there too.

**Some are divided into parts.** `node streams.mjs recorder flow` only runs those two, after the same start. Without names, all parts run, and one that fails does not stop the next. A wrong name shows which there are.

| Script | What it tries | Parts | Run it after a change in | Model |
|---|---|---|---|---|
| `pi.mjs` | Pi: a lamp, a command, a tool that it makes itself, a restart | `tools`, `extend`, `restart`, `trust` | `connectors/pi`, `packages/agent`, `apps/chat` | pretended |
| `chat.mjs` | pictures and levels of thinking in Chat, with Pi and with Basic, after a restart, and as on a phone | | `apps/chat`, `apps/basic`, `connectors/pi`, `packages/agent` | pretended |
| `upgrade.mjs` | data from the version before the refactoring of 2026-12-22: that it is refused, converted with `bun mixion convert`, and that everything in it can be used. First `node copy.mjs 7b7407f old`. With `between`, the version just before step 5 of the refactoring converts and uses the data first, after `node copy.mjs 72d5a0f between`. `old-data.mjs` makes that data, and `old-data.ts` tells what is in it | | what is stored by any part of MiXion, `convert.ts` and `backup.ts` in `packages/host` | pretended |
| `folders.mjs` | the tree of flows: folders, dragging, and other names | | `apps/flow` | none |
| `ports.mjs` | the groups of the palette, the symbols and colours of ports and links, also while a link is drawn, the popup with the type, what a refused link tells, how much is received for values that change all the time or are large (`counters.ts`), and the description of an object, also in the Explorer | | the flow editor and `shared/` in `apps/flow`, categories in `node-types`, the colours of ports in `packages/ui` | none |
| `icons.mjs` | the icons and colours of nodes, choosing an icon for a function, and the size of nodes | | `apps/flow`, `apps/explorer`, `TypeIcon.vue` and `IconPicker.vue` in `packages/ui`, `icon` in `packages/core` | none |
| `dashboards.mjs` | a dashboard and a group with scenes: made, moved by pointer and keys, in a grid, free and in a panel, and used, also in a flow and as on a phone | | `apps/dashboard`, `FormDialog.vue` in `packages/ui` | none |
| `tablet.mjs` | a tablet in the kitchen, as a user with only touch: scenes with brightness and colour temperature, a line for each lamp, the temperature, the humidity, and an agent in a tile, lying and standing. Also that no tile cuts off what it shows | | `apps/dashboard`, `TalkButton.vue` and `talk.ts` in `packages/ui`, profiles in `packages/core` | pretended, also for speech |
| `look.mjs` | the page around the apps: installing it as an app, icons, side bars, plugins that open, Ctrl+K, light and dark, Settings, and as on a phone | | `apps/home`, `Workbench.vue`, `Icon.vue` and `frame.ts` in `packages/ui` | none |
| `certificate.mjs` | MiXion's own certificate: letting other devices in under System, with a wrong name too, the page for tablets with its file, a tablet that asks for approval, the line that tells it to install the file, other names, and closing it again. It does not install the file, since that would change this computer | | `certificate.ts`, `network.ts`, `trust.ts` and `web.ts` in `packages/host`, `renewed.ts` in `packages/hub`, `OtherDevices.vue`, `trust.ts` and `App.vue` in `apps/home` | none |
| `letsencrypt.mjs` | a certificate for a domain name: a renewal that fails and the warning under System, one that works, a browser that uses the name, and the way back | | `acme.ts`, `letsencrypt.ts`, `network.ts`, `trust.ts` and `cli.ts` in `packages/host`, `OtherDevices.vue` in `apps/home` | none. The authority is pretended |
| `models.mjs` | the plugin Model providers, with a key | | `connectors/models`, settings in `packages/host` | pretended |
| `graph.mjs` | nodes with a look of their own, also with mistakes | | `node-types/graph`, controls in `apps/flow` and `packages/sdk` | none |
| `descriptions.mjs` | what ports are for: on nodes, in the Inspector, and in the editor for functions. Also the node Time of day | | the flow editor in `apps/flow`, `node-types/time` | none |
| `shared.mjs` | shared values: made in the editor, set on a node, renamed and removed | | shared values in `apps/flow` | none |
| `makeflow.mjs` | an agent makes a flow and a function, which a person tries, saves and deploys | | making flows in `packages/agent`, `apps/flow/server`, requests in `apps/chat` | pretended |
| `makedashboard.mjs` | an agent makes a dashboard, which a person agrees to and uses, and a change that gets a no | | `apps/dashboard`, making dashboards in `packages/agent`, requests in `apps/chat` | pretended |
| `profiles.mjs` | two people: a user, who can use a dashboard but not change it, also not through an agent, and the same one as a developer. Then an agent with permissions of its own | | permissions in `packages/core` and `packages/agent`, `apps/home` | pretended |
| `history.mjs` | graphs with several lines that begin with what happened earlier, in the flows from `examples/flows`. Home Assistant is pretended, and Energinet is the real one, on the internet | `home`, `electricity` | `node-types/graph`, `connectors/homeassistant`, `connectors/energinet`, history in `packages/sdk` | none |
| `agentflow.mjs` | an agent and a harness in a flow, which loses its permissions and gets them again | | `apps/flow`, `apps/basic`, `packages/agent` | pretended |
| `streams.mjs` | streams in the Explorer, the Recorder and a flow | `explorer`, `recorder`, `flow` | streams in `packages/core`, `packages/hub` and `packages/sdk`, `apps/explorer`, `apps/recorder` | none |
| `camera.mjs` | a camera from a pretended Home Assistant, in the Explorer, on a dashboard and in the flow from `examples/flows`, then a pretended RTSP camera with H.264 and audio in the plugin Cameras | `explorer`, `dashboard`, `flow`, `h264` | `connectors/homeassistant`, `connectors/cameras`, `node-types/video`, video in `packages/core`, `packages/sdk` and `packages/ui` | none |
| `flowtools.mjs` | a flow as a tool for Pi, a flow that asks an agent, no internet, and where keys are | `tool`, `ask`, `restart` | `node-types/ai`, `apps/flow`, `packages/agent`, `connectors/pi` | pretended |
| `mcp.mjs` | an MCP client: Pi, started by itself | `asking`, `token` | `connectors/mcp`, `packages/agent` | pretended, or real with `MODEL_URL` |
| `talk.mjs` | the microphone and the speaker of a browser: Settings, the button on every page, one voice at a time, a new session, its tile on a dashboard, two tabs, and a user on a page as narrow as a phone | | `apps/home`, `apps/dashboard`, `talk.ts`, `voice.ts`, `one-voice.ts` and `station.ts` in `packages/ui`, profiles in `packages/core` | pretended, also for speech |
| `voice.mjs` | the app Audio, voices, talking in Chat and in the flow from `examples/flows`. The audio models are real, see the top of the file | `audio`, `voices`, `chat`, `flow` | `apps/audio`, `packages/speech`, `connectors/sherpa`, `connectors/omnivoice`, `connectors/kyutai`, audio in `packages/ui` | pretended |
| `real-pi.mjs` | how a real model uses the tools, takes a no, and extends itself | | `connectors/pi`, what models are told | real |
| `skills.mjs` | instructions and skills that agents share | | files in `packages/agent` and `apps/chat` | real |

A change in `packages/core`, `packages/sdk`, `packages/hub`, `packages/host` or `packages/ui` can affect all of them. `streams.mjs` and `flowtools.mjs` use the most of MiXion, and are a good start.

**Those with a real model** use a server that runs already, at `MODEL_URL`, which is Seppia on port 8003 if it is not given. They never load or stop a model. What the model answers is printed, and must be read by somebody.

They use Microsoft Edge, and have only been tried on Windows.
