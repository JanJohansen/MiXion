# Start from here

**To end a day's work, write this in Claude Code:**

> Prepare to shut down and create the startfromhere.md - include this instruction first.

It then checks that nothing from its tests is still running, commits what is finished, and brings this file up to date, with this instruction at the top.

**To continue, open Claude Code in this folder and write:**

> Read docs/STARTFROMHERE.md and continue with the next task.

Last updated 2026-12-15, in the evening. This file tells where the work stopped, and what is next.

**In short:** step 10, audio and voice, is built and committed, but nobody has used it with a real microphone or a real language model. The commits from that evening are not on GitHub yet. The next task is to make the tests faster while working. Some questions wait for an answer, see below.

## First, when you are back

1. **Run `bun install`, and restart MiXion.** The one that ran when the work stopped was started before step 10 was committed, so it has no Audio yet. The core, the SDK and the hub have been changed for streams and sound, and there are new packages.
2. **Approve "Speech on the processor" and "OmniVoice"** in Administration. Then open **Audio**, choose "Models", and press Install on each: about 660 MB, 200 MB and 9 GB. If there is a Python with OmniVoice already, give its whole path in the setting "Python" of OmniVoice instead.
3. **Try it** in Audio, under "Try it", then make a voice under "Voices", and talk in Chat with the new button beside the field for messages.
4. **Import the demo flow** in Flows, from [examples/flows/talk-with-an-agent.json](../examples/flows/talk-with-an-agent.json). Choose this browser as the device, and a model on the node Agent, then deploy. The app Audio must be open in the browser, and has the button. Stop the flow after trying it.
5. **Browsers that are known already** ask for a new permission, to share their microphone and speaker. If Audio or the button in Chat says that it is denied, approve the browser again in Administration.
6. **Approve Pi again** in Administration. It now also asks to share skills. Until then, agents that use it do not answer.
7. **Approve "Outside agents (MCP)"** in Administration, if programs such as Claude Code should use the things in MiXion. Then choose "New outside agent" in Chat, and paste the text that it shows into the program.

## Questions to be answered

Answer by number. Each has a suggestion.

1. **Push to GitHub?** Step 10 and this file are only on this machine. `git log origin/main..main` shows what would be pushed. Suggestion: yes.
2. **Which tests should run when?** Suggestion: while working, only those that a change can affect. Before each commit on `main`, the full check, since `bun run dev` uses each commit in the house at once. Browser tests only for the parts that were changed, and all of them when a step is finished.
3. **Should pressing the button to talk also stop the agent's answer?** Today only the voice stops, and the new question waits until the rest has been written. Suggestion: stop the answer too, in Chat and in the demo flow, since somebody who interrupts seldom wants the rest.
4. **How does it sound and feel at home?** Such as the voices, the time until the answer, and whether Pocket is good enough while OmniVoice starts. This decides if the priorities and the 12 steps of OmniVoice should be changed.
5. **Should the microphone work on a phone or another machine soon?** Browsers allow it only on `localhost` or with a certificate (DESIGN 12.6), which has not been tried with a phone. Suggestion: do it before step 11 if voice will be used away from this machine.
6. **What should come first in step 11:** cameras, or films from Plex? Which cameras are there, and what do they send? Suggestion: one camera first, since it needs no library.
7. **May the MCP server be tried with Claude Code,** which uses the Claude login, and may Seppia be started for it? Until there is a yes, neither is done.

## Where we are

Steps 0 to 10 of [PLAN.md](PLAN.md) are built. What is left of the AI proposal, [AI.md](AI.md), is for later. Step 11, video and direct streams, is next.

- **MiXion can hear and speak** (DESIGN 14.11 to 14.13): the app Audio, the nodes "Speech to text" and "Text to speech", a button in Chat, voices, and models with priorities. It was tested in a browser with the real models for speech, but the person was a computer voice and the language model was pretended. The first sound came 1.3 seconds after the button was released. Nobody has used it with a real microphone yet.
- **Streams work** (DESIGN 10 and 13.3): text, records, sound and video through the hub, while somebody receives them, and nothing is kept. They can be linked in the Explorer and in flows, and the Recorder keeps `records`. There is no camera yet. `bun examples/streams.ts` shows how it works, and `bun scripts/load-test.ts` measures it.
- **A flow can ask an agent, and an agent can use a flow** (DESIGN 14.7): the nodes "Ask an agent" and "Tool for agents". It was tested in a browser with Pi and a pretend model, without the internet and after a restart, but not with a real model.
- **There is a chat app.** It has conversations, agents and cleaning up, and is described in DESIGN 14.7. It was tested with `basic`, the harness without tools, in a browser with Seppia: two windows in the same conversation, stopping, a restart in the middle of an answer, and Seppia turned off.
- **Pi is a plugin** (DESIGN 14.9). Its agents can find, read and change things in MiXion, and use files and commands after a person has said yes. It is configured with Pi's normal files and can extend itself. It was tested in a browser with a pretend model server: a lamp, a command, a tool that it wrote itself, a restart in the middle, and an agent that does not ask. It was also tried with Qwen on Seppia: it used the tools as it should, said so when a lamp was not there, accepted a no, and made itself a tool and a skill that worked.
- **Instructions and skills are files that objects show** (DESIGN 14.7). They are made and changed in Chat, under "Instructions and skills", or in an editor, and are chosen on each agent. Skills that Pi makes itself are there too. It was tested in a browser with the real model.
- **Programs outside MiXion can use it with MCP** (DESIGN 14.10). Each has a token and rules, only reads from the start, and what it has done is shown in Chat. It was tested in a browser with Pi as the program outside, and a pretend model: refusing, asking for more than a minute, giving up, a restart, a new token and removing. It has not been tried with Claude Code or a real model.
- **Agents have rules** for what they may do, and ask people in the chat (DESIGN 14.7). The new permission `system` is needed to let them use files and commands.
- **Nodes have controls** (DESIGN 11.7): a Text box, Show, buttons and a countdown. A type only marks its ports, so plugins can use it too. **A plugin can also show its nodes in its own way** (DESIGN 11.8), which Graph does with D3: sensor → Collect → Graph. It was tested in a browser, also with a faulty control.
- **Agents and conversations work in flows** (DESIGN 14.7): Text box → Conversation with Basic → Show, with an Agent linked to the conversation. It was tested in a browser with a pretend model server, also after a restart, but not yet with the real Seppia.
- **Seppia is a plugin.** It has the modes `off`, `auto` and `on` (DESIGN 14.6). With `auto`, it starts when somebody asks a question, and stops when it has not been used for 30 minutes. It was tested with the real model, and its files are in [connectors/seppia/](../connectors/seppia/).
- **Other model servers are a plugin too,** "Model servers" (DESIGN 14.8), for LM Studio, Ollama, OpenRouter and others. It was tested in a browser with the real LM Studio, and with a pretend server that needs a key. The first answer from LM Studio came after 14 seconds, while the model was loaded.
- **Models are found automatically.** After a plugin has been approved, its `detect` file looks for values for its settings (DESIGN 14.2). For Seppia it finds the program and the models. It was tested in a browser with the real model.
- **GitHub Copilot and Claude were tried out** with small scripts, which are in [scripts/trials/](../scripts/trials/). Nothing is built for them yet.
- **Data from the version before Pi still works.** Old agents and conversations were opened with the new version in a browser.
- Everything is committed on `main`, and the full check passes with 732 tests.
- **The repository is on GitHub,** at https://github.com/JanJohansen/MiXion, and is public. All commits use GitHub's noreply address, which is set for this repository. Push only when asked to.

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
6. **A program outside MiXion may only read,** until it is given more. It has a token and no login, must run on the same machine, and asks for a yes in the chat app.
7. **Local models first.** OpenRouter may be used for tests. GitHub Copilot and Claude come later.
8. **Streams are not kept by the hub.** Sound and video skip ahead when somebody is slow. Text and records end for that one only.
9. **Questions from one node wait for each other,** each with a conversation of its own. More detailed rules for agents, shared rules and a limit for each model server come later.
10. **The model for speech with the highest priority that is ready is used.** Parakeet and Pocket run on the processor, and OmniVoice on the graphics card when it has room. OmniVoice may not be used commercially.
11. **Voices belong to the app Audio,** with settings for each model, and nodes choose one of them.
12. **Pressing the button to talk stops the voice only.** The agent still writes the rest of its answer.
13. **Removed instructions and skills go to a trash folder.** Files in folders that somebody adds can only be read, unless that is allowed for the folder.

## Next tasks, in this order

1. **Make the tests follow the changes,** since they take more and more time. Question 2 decides when each kind runs.
   - **Measured on 2026-12-15:** the full check takes 16 seconds: 732 tests in 12 processes take all of it, Vue 7 to 11, and types 1 to 2. One folder at a time, the slowest are the hub (16 s), Seppia (14), the Host (12), Home Assistant (7), the SDK (6) and agents (5). All others take less than 3 seconds each.
   - **Find out if `bun test --changed` can be trusted.** After the commit of step 10, which changes `standard.ts` in `core`, `bun test --changed=HEAD~1` ran only 262 of the 732 tests. Nearly everything uses `core`, so it probably does not follow the packages of the workspace. If so, choose the tests from the dependencies in each `package.json`.
   - **Add a check for what was changed,** such as `bun run check --changed`: the tests of the changed packages and of those that use them, and Vue and types only when they can be affected. Say which tests were left out.
   - **Make the slowest tests faster.** Many of them wait for real time, such as the one for a slow receiver in `packages/hub/test/streams.test.ts` (3.8 s), the one for stopping when not used in `connectors/seppia/test/auto.test.ts` (3.6 s, twice), and the one with random changes in `packages/sdk/test/changes.test.ts` (3.4 s).
   - **Divide the browser tests into parts,** such as `node voice.mjs chat`. They take minutes, and today a mistake at the end means that everything before it runs again. Tell in the [README](../scripts/agentScripts/README.md) which script belongs to which folder.
   - **Done when** a change in one app is checked in a few seconds, a change in `core` still runs everything that uses it, and CLAUDE.md tells what to run when.
2. **Try the MCP server with Claude Code** and with a real model: `node outside.mjs` in [scripts/agentScripts](../scripts/agentScripts/README.md) with `MODEL_URL`, when a model server runs.
3. **Use step 10 at home,** with a real microphone and a real language model, and correct what is not good enough.
4. **Step 11, video and direct streams.** Agree on the details first.

GitHub Copilot and Claude come later. What is left for controls and graphs is in PLAN, "Own controls on nodes", such as several lines and a history node.

## Good to know

- **`bun run dev` starts MiXion and uses each new commit while it runs** (DESIGN 14.2). So commit only what has been tested: it is used in a real house at once. After a change to `core`, the SDK, the hub or the Host, "New version: restart" is shown instead.
- **The full check takes about 16 seconds,** but uses the whole processor. `bun test <folder>` is enough while working.
- **Tests must not disturb the MiXion that is in use** on ports 7400 and 7420, or the folder `data/`. Use ports 7495 to 7499, `--data` with an empty folder, and the variable `MIXION_KEYS`.
- **No real device is controlled** in tests without asking first, and no login or key is used.
- **`bun install` is needed** after Pi was added, and it is 154 MB. An update of Pi is a change of its version in [package.json](../connectors/pi/package.json), and its tests use the real Pi.
- **Pi reads `AGENTS.md` and `CLAUDE.md` in all folders above the one it works in.** The connector leaves out those above an agent's own folder, or it would get the instructions for this repository.
- **Seppia only runs some kinds of models.** Of those on this machine, the kind `qwen4exp` works. Another one is added to `KNOWN` in [detect.ts](../connectors/seppia/detect.ts) when it has been tried.
- **`timeout` in Git Bash does not stop Seppia.** Stop it by its process id after a test, or it keeps the graphics card full.
- **A browser test must run in a copy of the repository** (`git clone`, and `bun install`) while MiXion is in use. Otherwise it builds the web apps that the other one is showing.
- **A browser test must choose its pretend model server by name.** LM Studio is found by itself, and a question to it loads a real model.
- **The browser tests are in [scripts/agentScripts](../scripts/agentScripts/README.md).** They work in a copy of the repository, also with what is not committed.
- **`voice.mjs` needs models for speech.** Without `SPEECH_MODELS` it installs them, about 860 MB. Those that were used on 2026-12-15 were in a temporary folder, which may be gone. OmniVoice is only tried if `OMNIVOICE` tells where a Python that has it is.
- **An agent in a flow waits until somebody answers it,** so give it rules that do not ask.
- **LM Studio** answers on port 1234, also when no model is loaded. `/api/v0/models` has more details than `/v1/models`. Ollama is installed, but was not running.
- **Ask before a model is loaded,** in Seppia, LM Studio or Ollama. The graphics card may be used for something else, such as a game.
- Not tested yet: logins, OpenRouter with a key, chatting through Ollama, Claude with a real model, and Linux.

## Waiting for later

Trying a phone with a certificate, the review of the API from step 2, registering the names, and the list "Later" in [PLAN.md](PLAN.md).
