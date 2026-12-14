# Start from here

**To end a day's work, write this in Claude Code:**

> Prepare to shut down and create the startfromhere.md - include this instruction first.

It then checks that nothing from its tests is still running, commits what is finished, and brings this file up to date, with this instruction at the top.

**To continue, open Claude Code in this folder and write:**

> Read docs/STARTFROMHERE.md and continue with the next task.

Last updated 2026-12-14, 22:50. This file tells where the work stopped, and what is next.

## First, when you are back

1. **Restart MiXion.** The one that ran when the work stopped was started before Pi was added, so it does not have it. Start it again, or press "New version: restart". `bun install` has been run in this folder.
2. **Approve Pi** in Administration. It asks to read and control everything, since the rules of each agent decide the rest.
3. **Choose what an agent may do,** in Chat. Agents from before have no rights until then. Once they have, start a new conversation, since the old ones are run without tools.
4. **Answer one question:** may Qwen be loaded in Seppia, to try Pi with a real model? It was asked when the work stopped, and has not been answered. It fills most of the graphics card for a few minutes. The test uses a pretend lamp in a copy of the repository, and the model is unloaded afterwards.

## Where we are

Steps 0 to 8 of [PLAN.md](PLAN.md) are built. Step 9A, AI chat, has begun. Its proposal is [AI.md](AI.md).

- **There is a chat app.** It has conversations, agents and cleaning up, and is described in DESIGN 14.7. It was tested with `basic`, the harness without tools, in a browser with Seppia: two windows in the same conversation, stopping, a restart in the middle of an answer, and Seppia turned off.
- **Pi is a plugin** (DESIGN 14.9). Its agents can find, read and change things in MiXion, and use files and commands after a person has said yes. It is configured with Pi's normal files and can extend itself. It was tested in a browser with a pretend model server: a lamp, a command, a tool that it wrote itself, a restart in the middle, and an agent that does not ask. **It has not been tried with a real model yet.**
- **Agents have rules** for what they may do, and ask people in the chat (DESIGN 14.7). The new permission `system` is needed to let them use files and commands.
- **Nodes have controls** (DESIGN 11.7): a Text box, Show, buttons and a countdown. A type only marks its ports, so plugins can use it too. **A plugin can also show its nodes in its own way** (DESIGN 11.8), which Graph does with D3: sensor → Collect → Graph. It was tested in a browser, also with a faulty control.
- **Agents and conversations work in flows** (DESIGN 14.7): Text box → Conversation with Basic → Show, with an Agent linked to the conversation. It was tested in a browser with a pretend model server, also after a restart, but not yet with the real Seppia.
- **Seppia is a plugin.** It has the modes `off`, `auto` and `on` (DESIGN 14.6). With `auto`, it starts when somebody asks a question, and stops when it has not been used for 30 minutes. It was tested with the real model, and its files are in [connectors/seppia/](../connectors/seppia/).
- **Other model servers are a plugin too,** "Model servers" (DESIGN 14.8), for LM Studio, Ollama, OpenRouter and others. It was tested in a browser with the real LM Studio, and with a pretend server that needs a key. The first answer from LM Studio came after 14 seconds, while the model was loaded.
- **Models are found automatically.** After a plugin has been approved, its `detect` file looks for values for its settings (DESIGN 14.2). For Seppia it finds the program and the models. It was tested in a browser with the real model.
- **GitHub Copilot and Claude were tried out** with small scripts, which are in [scripts/trials/](../scripts/trials/). Nothing is built for them yet.
- **Data from the version before Pi still works.** Old agents and conversations were opened with the new version in a browser.
- Everything is committed on `main`, and the full check passes with 601 tests. The repository has no remote, so it is only on this machine.

## Seppia

It has been approved and set up in the MiXion that is in use. After the update to `seppia.Server@2`, its mode is `auto`, also if it was switched on before. Choose `on` in the Explorer if it should always run, or `off` to keep the graphics card free. The log says once that the saved value `ins.on` is not used, which is as it should be.

The chat app starts it when somebody asks a question. Programs that use its address directly keep it running, but cannot start it.

To set it up from the start:

1. Start MiXion with `bun mixion start`, and open http://localhost:7400.
2. Approve **Seppia** under **Administration**, choose a model from the list, and save. Nothing else is needed. If the model is not in the list, add its folder under "Folders with models".
3. Open **Chat**, create the first agent, and ask something. The first answer comes after 10 to 20 seconds, while the model is loaded.

With only the model chosen, Seppia takes what is free on the graphics card, which gave a context of 200,000 to 250,000 tokens. To have 256,000 tokens and use about 20 GB, set Context to `256000` and Other options to `--drafter mtp --quant kv=seal2 --embed-host`.

**The model must fit the graphics card.** With those options, `Qwen4-35B-A3B-UD-IQ4_XS` (32 GB) gave about 300 tokens per second, and `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M` (38.5 GB) gave 1, since the card became full. The chat shows the speed, and a warning when this happens. `--vram-budget 21gb` may help with the larger one, but has not been tried.

## What was decided last

1. **Skills and instructions are files** in the data folder. Objects show them, and can edit them. Other folders can be added.
2. **An agent may use the harness's own tools** for files and commands, but asks each time unless that is changed for the agent. The new permission is `system`.
3. **Old conversations are removed** after 30 days, but the time can be changed. A session manager, which is also a node, takes care of it.
4. **Recurring conversations are grouped by what started them,** and rules can clean up by that, by agent or by model (DESIGN 14.7).
5. **Pi has a fixed version in its plugin,** is configured with its own normal files, and can extend itself. Each agent has a folder of its own, unless another one is chosen.
6. **An MCP server that any agent can connect to,** also from outside MiXion, comes later.
7. **Local models first.** OpenRouter may be used for tests. Logging in to GitHub Copilot and Claude waits.

## Next tasks, in this order

1. **Try Pi with a real model,** such as Qwen on Seppia, when the question at the top has been answered. See whether it uses the tools as it should, what it does after a no, and whether it can extend itself.
2. **Instructions and skills as files** that objects show and edit (AI.md, section 4).
3. **GitHub Copilot,** and then Claude.

An MCP server that any agent can connect to comes after that (AI.md, section 7). What is left for controls and graphs is in PLAN, "Own controls on nodes", such as several lines and a history node. A node for flows that starts a new conversation for each question, and `maxRunning`, are also still to come (AI.md, section 6).

## Good to know

- **`bun run dev` starts MiXion and uses each new commit while it runs** (DESIGN 14.2). So commit only what has been tested: it is used in a real house at once. After a change to `core`, the SDK, the hub or the Host, "New version: restart" is shown instead.
- **The full check takes about 12 seconds,** but uses the whole processor. `bun test <folder>` is enough while working.
- **Tests must not disturb the MiXion that is in use** on ports 7400 and 7420, or the folder `data/`. Use ports 7495 to 7499, `--data` with an empty folder, and the variable `MIXION_KEYS`.
- **No real device is controlled** in tests without asking first, and no login or key is used.
- **`bun install` is needed** after Pi was added, and it is 154 MB. An update of Pi is a change of its version in [package.json](../connectors/pi/package.json), and its tests use the real Pi.
- **Pi reads `AGENTS.md` and `CLAUDE.md` in all folders above the one it works in.** The connector leaves out those above an agent's own folder, or it would get the instructions for this repository.
- **Seppia only runs some kinds of models.** Of those on this machine, the kind `qwen4exp` works. Another one is added to `KNOWN` in [detect.ts](../connectors/seppia/detect.ts) when it has been tried.
- **`timeout` in Git Bash does not stop Seppia.** Stop it by its process id after a test, or it keeps the graphics card full.
- **A browser test must run in a copy of the repository** (`git clone`, and `bun install`) while MiXion is in use. Otherwise it builds the web apps that the other one is showing.
- **A browser test must choose its pretend model server by name.** LM Studio is found by itself, and a question to it loads a real model.
- **The scripts for the browser tests are not in the repository.** They are in a temporary folder that can be emptied at any time, `C:\Users\jan\AppData\Local\Temp\claude\s\481972396337\scratchpad\browser`. The most useful are `pi.mjs`, `upgrade.mjs`, `models.mjs` and `graph.mjs`.
- **An agent in a flow waits until somebody answers it,** so give it rules that do not ask.
- **LM Studio** answers on port 1234, also when no model is loaded. `/api/v0/models` has more details than `/v1/models`. Ollama is installed, but was not running.
- **Ask before a model is loaded,** in Seppia, LM Studio or Ollama. The graphics card may be used for something else, such as a game.
- Not tested yet: logins, OpenRouter with a key, chatting through Ollama, Claude with a real model, and Linux.

## Waiting for later

Trying a phone with a certificate, the review of the API from step 2, registering the names, and the list "Later" in [PLAN.md](PLAN.md).
