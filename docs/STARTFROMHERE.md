# Start from here

**To end a day's work, write this in Claude Code:**

> Prepare to shut down and create the startfromhere.md - include this instruction first.

It then checks that nothing from its tests is still running, commits what is finished, and brings this file up to date, with this instruction at the top.

**To continue, open Claude Code in this folder and write:**

> Read docs/STARTFROMHERE.md and continue with the next task.

Last updated 2026-12-18. This file tells where the work stopped, and what is next.

**In short:** step 10, audio and voice, is built, and has been used at home. A new model for speech begins to speak after about 0.8 seconds instead of 1.8. The doorbell can be seen through Home Assistant, with 3 pictures each second, and the new plugin Cameras gets H.264 and sound straight from a camera. It has only been tried with a pretended camera, and the real doorbell is tried next. The soft "k" before each sentence comes from a soft sound in the voice sample, which RNNoise keeps and OmniVoice copies. Samples are now cleaned with DPDFNet, which removes most of it, and it can be chosen what is said in one go, which makes it come less often. The cleaning of samples had two mistakes, which are corrected.

## First, when you are back

1. **Run `bun install`, and restart MiXion.** The core and the SDK have been changed for video, the core also for speech, and there are new plugins.
2. **Turn cameras on:** Administration, Home Assistant, "Include cameras", and save. It needs no new approval. Open the camera in the Explorer and press Receive: it tells how many pictures come each second. Of a Reolink camera, Home Assistant only has "Fluent" from the start, which is enough.
3. **Import the flow for the doorbell** in Flows, from [examples/flows/somebody-at-the-door.json](../examples/flows/somebody-at-the-door.json). Choose the "Visitor" sensor, the camera and this browser instead of those in the file, then deploy. When somebody rings, the picture is shown for a minute, and "Somebody is at the door" is said. The app Audio must be open in the browser that speaks.
4. **A smooth picture from the doorbell, with sound:** turn RTSP on in the Reolink app, under the settings for the network. Approve "Cameras" in Administration, add a camera named Doorbell with the address `rtsp://<the doorbell's address>/h264Preview_01_sub`, a user of the doorbell and its password, and save. Open it in the Explorer and press Receive on `video` and on `audio`. Then import [examples/flows/somebody-at-the-door-video.json](../examples/flows/somebody-at-the-door-video.json), which is the flow from 3 with this camera. Remove or stop the flow from 3 first, since only one flow can speak in the browser.
5. **Let it speak sooner:** approve "Pocket by Kyutai" in Administration. To copy voices, accept the terms at https://huggingface.co/kyutai/pocket-tts, make a token that may read at https://huggingface.co/settings/tokens, and write it in the settings of the plugin. Then press Install on "Pocket 100M" and "Pocket 18M" in Audio, under "Models". They are about 220 and 110 MB. Compare them with the others on the page of a voice.

6. **Remove the "k" from the voice:** approve "Speech on the processor" again in Administration, since it now also asks to share what removes noise. Until then, it does not run, and nothing writes what is said. Press Install on "DPDFNet" in Audio, under "Models": 15 MB. Then make the voice again from the same file, and check the text, since a word can be written differently when the noise is gone.
7. **Choose what is said in one go** in Audio, under "Voices". With OmniVoice, try "The first sentence, then the rest together".

If these have not been done already:

8. **Approve "Speech on the processor" and "OmniVoice"** in Administration. Then open **Audio**, choose "Models", and press Install on each: about 660 MB, 200 MB, 15 MB and 9 GB. If there is a Python with OmniVoice already, give its whole path in the setting "Python" of OmniVoice instead.
9. **Try it** in Audio, under "Try it", then make a voice under "Voices", and talk in Chat with the new button beside the field for messages.
10. **Import the demo flow** in Flows, from [examples/flows/talk-with-an-agent.json](../examples/flows/talk-with-an-agent.json). Choose this browser as the device, and a model on the node Agent, then deploy. The app Audio must be open in the browser, and has the button. Stop the flow after trying it.
11. **Browsers that are known already** ask for a new permission, to share their microphone and speaker. If Audio or the button in Chat says that it is denied, approve the browser again in Administration.
12. **Approve Pi again** in Administration. It now also asks to share skills. Until then, agents that use it do not answer.
13. **Approve "Outside agents (MCP)"** in Administration, if programs outside MiXion should use the things in it. Then choose "New outside agent" in Chat, and paste the text that it shows into the program.

## Questions to be answered

Answer by number. Each has a suggestion.

1. **How does the doorbell's H.264 look,** and how many pictures come each second? It is tried on 2026-12-18. The Explorer tells it. If it shows a problem, it tells what is wrong, such as H.265 or a refused password. Suggestion: if it works, the large stream comes next, as a higher quality.
2. **Does the camera give sound?** Neither flow for the doorbell plays it: they only say "Somebody is at the door". Press Receive on `audio` of the camera in the Explorer, which shows the format and how much comes each second, but does not play it. To hear it, stop the flow for the doorbell, and link `audio` of the camera to `audio` of a browser with the Audio app open.
3. **Should the node Screen also play sound?** It would get an in `audio`, and play it in the browser that shows the picture, while it is on and somebody has turned the sound on. Now a speaker only takes one link, so a camera and a voice cannot share it. Suggestion: yes.

## Where we are

Steps 0 to 10 of [PLAN.md](PLAN.md) are built. What is left of the AI proposal, [AI.md](AI.md), is for later. Step 11, video and direct streams, is next.

- **MiXion can hear and speak** (DESIGN 14.11 to 14.13): the app Audio, the nodes "Speech to text" and "Text to speech", a button in Chat, voices, and models with priorities. It was tested in a browser with the real models for speech, but the person was a computer voice and the language model was pretended. The first sound came 1.3 seconds after the button was released. It has been used at home since, with a real microphone and Qwen on Seppia.
- **Streams work** (DESIGN 10 and 13.3): text, records, sound and video through the hub, while somebody receives them, and nothing is kept. They can be linked in the Explorer and in flows, and the Recorder keeps `records`. `bun examples/streams.ts` shows how it works, and `bun scripts/load-test.ts` measures it.
- **Cameras in Home Assistant can be watched** (DESIGN 14.5), in the Explorer and on the new node Screen, once they are turned on in the settings. A camera only works while somebody sees it. The real doorbell gives 3 pictures each second this way.
- **Cameras give H.264 and sound straight from the camera** (DESIGN 14.15), with the new plugin Cameras, which reads RTSP itself. Browsers decode the video with WebCodecs, and the sound becomes samples with FAAD2. It was tested in a browser with a pretended camera that sends a test picture and a tone, in the Explorer and on the node Screen, but not with the real doorbell.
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
- **The tests follow the changes** since 2026-12-17: `bun run check --changed`. The slowest tests were made faster, and the long browser tests have parts. `skills.mjs` and `real-pi.mjs` have not been divided, since they need a real model to be tried.
- **The Recorder could show a gap after the first event or record that followed it.** This was found by a test that sometimes failed, and is corrected. What was recorded before is not changed.
- Everything is committed on `main`, and the full check passes with 803 tests.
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
7. **Local models first.** OpenRouter may be used for tests. GitHub Copilot and Claude come later, see 16.
8. **Streams are not kept by the hub.** Sound and video skip ahead when somebody is slow. Text and records end for that one only.
9. **Questions from one node wait for each other,** each with a conversation of its own. More detailed rules for agents, shared rules and a limit for each model server come later.
10. **The model for speech with the highest priority that is ready is used.** Parakeet and Pocket run on the processor, and OmniVoice on the graphics card when it has room. OmniVoice may not be used commercially.
11. **Voices belong to the app Audio,** with settings for each model, and nodes choose one of them.
12. **Pressing the button to talk also stops the agent's answer** (2026-12-17). "Be silent" only stops the voice. A flow that was imported before this needs a link from `began` of "Speech to text" to `stop` of the conversation.
13. **Removed instructions and skills go to a trash folder.** Files in folders that somebody adds can only be read, unless that is allowed for the folder.
14. **Only what a change can affect is tested while working,** everything before each commit, and browser tests for the folders that were changed. [CLAUDE.md](../CLAUDE.md) has the details.
15. **Voice on an Android phone and watch is wanted,** but waits (2026-12-17).
16. **Everything with Claude or GitHub Copilot is for later,** also trying the MCP server with Claude Code (2026-12-17).
17. **The first camera is the Reolink doorbell,** through Home Assistant and with JPEG pictures first. It has power from a cable, so it may be watched for as long as somebody wants (2026-12-17).
18. **A voice may be without its text,** since only OmniVoice uses it (2026-12-17).
19. **Samples are cleaned when a voice is made:** noise is removed with RNNoise, pauses can be made quieter, and the level of speech is evened out. What the models say is not changed, since that would have to wait for all of it. Better models for noise may come later.
20. **OmniVoice works with a voice without text,** which was tried with a sample in another language (2026-12-17).
21. **RNNoise is not good enough for voice samples:** "Quieter pauses" did not remove the small sound between words. Other models are looked into (2026-12-17).
22. **H.264 comes straight from the cameras,** with a new connector Cameras that reads RTSP itself (DESIGN 14.15). The camera in Home Assistant stays. The small stream comes first, with its sound. Sound is decoded with FAAD2, which has the licence GPL-2.0 (2026-12-17).
23. **Quieter pauses reach short gaps** (2026-12-18). Speech was held for 100 ms on each side, so gaps of up to 200 ms were never changed. Now it is 30 ms. RNNoise's result also came 20 ms late, which gave an echo when "Remove noise" was below 100%.
24. **What is said in one go can be chosen** (2026-12-18): each sentence, the first one and then the rest together, or everything (DESIGN 14.11). Each sentence is still what is used if nothing is chosen.
25. **DPDFNet cleans samples of voices** when it is installed, and RNNoise otherwise (2026-12-18, DESIGN 14.11). Both can be chosen. Samples for the older Pocket begin with 350 ms of silence. A sound before the first word is not cut from what a model says yet.

## Next tasks, in this order

1. **Try the doorbell with the plugin Cameras** together, see "First, when you are back", and then the large stream as a higher quality.
2. **Hear if the "k" is gone** in a voice that is made again with DPDFNet. If some of it is left, cutting a sound that stands alone before the first word can be looked into. It waits, since it could cut real speech.
3. **Copy a voice with Pocket 100M,** and compare how the models sound. All models stay, so that they can be compared.
4. **The rest of step 11,** video and direct streams. Agree on the details first.

**Where the "k" comes from, found on 2026-12-18.** A recording that is used at home has a soft sound between its first two sentences. OmniVoice read 60 sentences with each version of it:

| Sample | Sentences with a sound alone before the first word | How loud it is | First word after |
|---|---|---|---|
| cleaned with RNNoise | 49 of 60 | -20 dB | 0.63 s |
| the same, with the soft sound cut out | 21 of 60 | -33 dB | |
| cleaned with DPDFNet | 14 to 19 of 60 | -33 dB | 0.23 to 0.29 s |

In a text of five pieces, it came this many times:

| What is said in one go | With RNNoise | With DPDFNet |
|---|---|---|
| each sentence | 3.6 | 0.7 |
| the first, then the rest | 1.8 | 0.2 |
| everything | 0.6 | 0 |

- **The older Pocket also became better.** With five cuts of the same recording, it said 50 of 50 sentences right when DPDFNet had cleaned them, and 40 with RNNoise. Both had the 350 ms of silence.
- **The words were as clear in all three ways,** and the first sound came after 0.6 seconds in each of them when the whole text was there already.
- **The text of the sample should be there for OmniVoice.** Without it, 39% of the words were wrong with this recording.

**Models for removing noise, compared on 2026-12-18.** Breaths, mouth sounds, clicks, hum and a faint voice were put between the words of 12 recordings, 30 dB under the speech. Then Pocket copied voices from some of them.

| Model | Size, licence | Between words in a copied voice, against RNNoise | Change of clean speech, 0 to 8 kHz | Work for 1 second of sound, 4 threads |
|---|---|---|---|---|
| RNNoise | in the page | | 2.2 dB | 0.2 s, 1 thread |
| DPDFNet, large, 48 kHz | 15 MB, Apache-2.0 | 1.3 dB louder, ± 3.0 | 1.0 dB | 0.5 s |
| Voice Isolator | 260 MB, Apache-2.0 | 0.4 dB louder, ± 2.8 | 1.4 dB | 11 s |
| DeepFilterNet3 | 27 MB as a program, MIT or Apache-2.0 | not tried, leaves most quiet sounds | 0.9 dB | 0.1 s, 1 thread |
| GTCRN | 0.5 MB, MIT | not tried, only has 16 kHz | 3.2 dB | 0.06 s |

- **These are public recordings with added sounds,** and in copied voices no model was clearly better there. With the recording above, DPDFNet was.
- **Any cleaning helped:** the sound between words became 6 to 7 dB quieter in copied voices than without it. Making everything silent that is 25 dB under the speech gave no clear gain there.
- **RNNoise leaves faint voices,** at 32 dB under the speech. DPDFNet leaves them at 36 and Voice Isolator at 37.
- **DPDFNet changes the voice less,** and runs in `sherpa-onnx`, which the plugin "Speech on the processor" has already. It is the one that was added.

What is left for controls and graphs is in PLAN, "Own controls on nodes", such as several lines and a history node.

## Good to know

- **`bun run dev` starts MiXion and uses each new commit while it runs** (DESIGN 14.2). So commit only what has been tested: it is used in a real house at once. After a change to `core`, the SDK, the hub or the Host, "New version: restart" is shown instead.
- **The full check takes about 11 seconds,** but uses the whole processor. `bun run check --changed` is enough while working, and tells what it left out. [CLAUDE.md](../CLAUDE.md) tells what to run when.
- **`bun test --changed` must not be used.** It does not follow imports from one package to another: after a change in `core` it ran 9 of 71 files. `scripts/affected.ts` uses the package.json files instead, and a test makes sure that they tell everything.
- **Hooks in a file that tests share only work in the first file that uses it,** when `bun test` runs without `--parallel`. So `afterEach(cleanUp)` is written in each test file.
- **Tests must not disturb the MiXion that is in use** on ports 7400 and 7420, or the folder `data/`. Use ports 7495 to 7499, `--data` with an empty folder, and the variable `MIXION_KEYS`.
- **No real device is controlled** in tests without asking first, and no login or key is used.
- **`bun install` is needed** after Pi was added, and it is 154 MB. An update of Pi is a change of its version in [package.json](../connectors/pi/package.json), and its tests use the real Pi.
- **Pi reads `AGENTS.md` and `CLAUDE.md` in all folders above the one it works in.** The connector leaves out those above an agent's own folder, or it would get the instructions for this repository.
- **Seppia only runs some kinds of models.** Of those on this machine, the kind `qwen4exp` works. Another one is added to `KNOWN` in [detect.ts](../connectors/seppia/detect.ts) when it has been tried.
- **`timeout` in Git Bash does not stop Seppia.** Stop it by its process id after a test, or it keeps the graphics card full.
- **A browser test must run in a copy of the repository** (`git clone`, and `bun install`) while MiXion is in use. Otherwise it builds the web apps that the other one is showing.
- **A browser test must choose its pretend model server by name.** LM Studio is found by itself, and a question to it loads a real model.
- **The browser tests are in [scripts/agentScripts](../scripts/agentScripts/README.md).** They work in a copy of the repository, also with what is not committed. The long ones have parts, such as `node voice.mjs chat`.
- **`voice.mjs` needs models for speech.** Without `SPEECH_MODELS` it installs them, about 880 MB. Those that were used on 2026-12-17 were in a temporary folder, which may be gone. Its part `voices` needs `VOICE_SAMPLE`, of at most 12 seconds. Pocket by Kyutai is only tried if `KYUTAI` tells where its files are, and OmniVoice if `OMNIVOICE` tells where a Python that has it is.
- **A call has at most 1 MB,** which a test with a short sound does not show. Larger things are sent in parts or as a stream.
- **An agent in a flow waits until somebody answers it,** so give it rules that do not ask.
- **LM Studio** answers on port 1234, also when no model is loaded. `/api/v0/models` has more details than `/v1/models`. Ollama is installed, but was not running.
- **Ask before a model is loaded,** in Seppia, LM Studio or Ollama. The graphics card may be used for something else, such as a game.
- Not tested yet: logins, OpenRouter with a key, chatting through Ollama, the MCP server with a real model, and Linux.

## Waiting for later

Everything with Claude or GitHub Copilot, choosing a licence for MiXion (then check FAAD2 in the connector Cameras, which is GPL-2.0, and the licences of other parts), trying a phone with a certificate, the review of the API from step 2, registering the names, and the list "Later" in [PLAN.md](PLAN.md).
