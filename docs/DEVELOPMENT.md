# Working on MiXion

[AGENTS.md](../AGENTS.md) has the commands, what to run when, and the main rules. This file has where things are, and what has cost time before.

## Folders

```
mixion/
├── packages/          never depend on apps, node-types or connectors
│   ├── core/          types, matching, objects, updates, links, permissions; no I/O
│   ├── sdk/           createHub(), WebSocket client, reconnect
│   ├── hub/           Bun server, SQLite, gateway
│   ├── host/          installs and runs plugins, serves web apps, certificates, backup
│   ├── ui/            Vue components that the web apps share
│   ├── agent/         what all harness types have in common
│   ├── speech/        what all audio models have in common
│   └── protocol-tests/  test cases as JSON, for clients in any language
├── apps/              each in plugin format, most with `server/` and `web/`
│   ├── home/          the page around all web apps, with administration and settings
│   ├── explorer/  flow/  dashboard/  recorder/  audio/
│   ├── chat/          sessions, agents and the session manager
│   └── basic/         the smallest harness type, without tools
├── node-types/        nodes for flows: ai, graph, logic, math, time, video
├── connectors/        other systems, models and harness types
├── templates/plugin/  example with server, web and node types
├── plugins/           ignored by Git: plugins from other repositories
├── examples/          objects to look at, a demo page, and flows to import
├── scripts/           checks, measurements and browser tests
└── docs/
```

`packages/` keeps the hub free of knowledge about flows, and any app or connector can be moved to a repository of its own. All folders except `plugins/` are Bun workspaces. DESIGN 14.3 tells why `plugins/` is not.

Tools: Bun, `bun test`, TypeScript in strict mode, and Vue 3 with Vite for the web apps.

## While MiXion is in use

- **`bun run dev` uses each new commit while it runs** (DESIGN 14.2). So commit only what has been tested: it is used in a real house at once. After a change to `core`, the SDK, the hub or the Host, "New version: restart" is shown instead.
- **Tests must not disturb the MiXion that is in use** on ports 7400 and 7420, or the folder `data/`. Use ports 7494 to 7499, `--data` with an empty folder, and the variable `MIXION_KEYS`.
- **No real device is controlled** in tests without asking first, and no login or key is used.
- **Ask before a model is loaded,** in Seppia, LM Studio or Ollama. The graphics card may be used for something else, such as a game.

## Tests

- **`bun test --changed` must not be used.** It does not follow imports from one package to another: after a change in `core` it ran 9 of 71 files. `scripts/affected.ts` uses the package.json files instead, and a test makes sure that they tell everything.
- **Wait for what a test needs, and not for a fixed time.** A test that slept for 50 ms before it counted events only failed when the computer was busy, such as with a game.
- **Save all that the full check prints,** and not only its end. A test that fails once in ten runs is otherwise lost without its name.
- **A pretended server that was silent must stay silent on that connection.** The one for Home Assistant lost a question and then answered the next, which no network does, so a test failed now and then when the computer was busy.
- **Hooks in a file that tests share only work in the first file that uses it,** when `bun test` runs without `--parallel`. So `afterEach(cleanUp)` is written in each test file.
- **Run browser tests with `node scripts/agentScripts/run.mjs <names>`.** It makes a copy of the repository, since the test would otherwise build the web apps that the MiXion in use is showing. It runs them one after the other on 6 threads. Do not run the full check at the same time. See the [README](../scripts/agentScripts/README.md).
- **Look for `svg` in a part of a node, and not in the whole node.** The symbols of the ports are SVG too. The area of a plugin has the class `own`.
- **Windows may remove old files from that copy,** so `copy.mjs` installs everything again when some are missing.
- **A browser test must choose its pretended model provider by name.** LM Studio is found by itself, and a question to it loads a real model.
- **`voice.mjs` needs audio models.** Without `SPEECH_MODELS` it installs them, about 880 MB. Its part `voices` needs `VOICE_SAMPLE`, of at most 12 seconds. Pocket by Kyutai is only tried if `KYUTAI` tells where its files are, and OmniVoice if `OMNIVOICE` tells where a Python that has it is.
- **A call has at most 1 MB,** which a test with a short recording does not show. Larger values are sent in parts or as a stream.

## Web apps

- **An element that Vue moves in the page loses the focus,** so the next key goes nowhere. `Board.vue` gives it back when a tile has got another place in the order.
- **A class in a component can also be one in [style.css](../packages/ui/src/style.css),** which all web apps use. `scoped` does not prevent that, so a tile with the class `panel` got a border that nobody had asked for. A component's own styles also reach the outermost element of the components in it, so `talk` in a tile changed the button inside.
- **A picture that is taken right after a change of colours shows half of it,** since tiles change slowly. A dark dashboard looked as if its text could not be read. Wait for the colour first, as `dashboards.mjs` does.
- **A press outside a round corner does not reach the element,** although it is inside its square. The corner that changes the size of a tile is therefore square, and only drawn round.
- **Something in a hidden part of a page is not there for a browser test.** Plugins in Administration are closed when the page is loaded again, so a test must open the line before it looks for settings, as `models.mjs` does.

## Pi and model providers

- **An update of Pi is a change of its version** in [package.json](../connectors/pi/package.json), and its tests use the real Pi.
- **Pi reads `AGENTS.md` and `CLAUDE.md` in all folders above the one it works in.** The connector leaves out those above an agent's own folder, or it would get the instructions for this repository.
- **Seppia only runs some kinds of models.** Another one is added to `KNOWN` in [detect.ts](../connectors/seppia/detect.ts) when it has been tried.
- **`timeout` in Git Bash does not stop Seppia.** Stop it by its process id after a test, or it keeps the graphics card full.
- **Copy the sessions of a measurement before the next one.** `flow-models` and `dashboard-models` write each try to a file in the temporary folder, and the next run writes over it. A try that was wrong can only be explained from its file.
- **LM Studio** answers on port 1234, also when no model is loaded. `/api/v0/models` has more details than `/v1/models`.

## Looking into a tablet

- **A page in Chrome on Android can be debugged by USB,** with `adb forward tcp:9333 localabstract:chrome_devtools_remote` and then `http://127.0.0.1:9333/json/list`. `adb` needs `-s <serial>` if an emulator runs too. `adb shell dumpsys audio` tells when Chrome opened its audio outputs, and when the microphone was on.
- **Look at whether audio arrives before the speaker is suspected.** On 2026-12-19 a voice that stopped on a tablet had an output that ran all the time, and 79 seconds of audio came in 113. A later answer of 14 minutes had no gap.
- **An app frame and the page around it have a speaker each,** so "Test the speaker" in Settings tells nothing about the voice in Chat.

## Certificates

- **The microphone and H.264 also work when a browser continues in spite of the warning,** at least in Edge. This is good for a quick try, but such a browser would also accept a stranger.
- **The TLS library of Bun refuses a certificate for an address** if its root has a list of allowed addresses. MiXion's root therefore only limits names.
