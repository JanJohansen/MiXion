# Start from here

**To end a day's work, write this in Claude Code:**

> Sum up, clean up and prepare to continue later. Especially startfromhere.md. Include this latest instruction. Then push. - ready to resume from scratch.

It then checks that nothing from its tests is still running, removes what they have left behind, commits what is finished, brings this file up to date with this instruction at the top, and pushes `main` to GitHub. A new session must be able to go on from this file alone.

**To continue, open Claude Code in this folder and write:**

> Read docs/STARTFROMHERE.md and continue with the next task.

Last updated 2026-12-19. This file tells where the work stopped, and what is next.

## In short

- **Built and used at home:** devices, flows, the Recorder, agents in Chat, voice, graphs, and the doorbell with video and sound.
- **Built in the last days, and hardly used yet:** the new look, shared values, flows and dashboards that an agent makes, dashboards with scenes, permissions that follow the person who asks, a certificate for tablets, and a button on every page to talk with an agent.
- **Nothing is half finished.** Everything is committed, the full check passes with 1016 tests, and no test is running.
- **A real model makes dashboards well,** 17 of 18, see "What was measured" below. No question waits for an answer.
- **Films, Plex, users, and talking through the doorbell wait.**

[DESIGN.md](DESIGN.md) is what is built, [PLAN.md](PLAN.md) the order, and [PROPOSALS.md](PROPOSALS.md) what was agreed on for the look, the dashboards and the agents. [GUIDE.md](userguides/GUIDE.md) is for those who use MiXion.

## First, when you are back

1. **Restart MiXion,** if it says that there is a new version, and then **approve Pi again** in Administration. It asks for a new permission, to act for whoever asks. Until then, its agents do not answer.
2. **Turn on the microphone and the speaker** in Settings, at the bottom left, in each browser that flows use or that you want to talk with. The app Audio does not do it any more, so a flow that speaks in a browser is silent until then. The nodes in flows stay as they are. Then hold the microphone among the icons, and ask something. Browsers that may not talk with agents yet ask for that permission by themselves, after the restart.
3. **Let a tablet use MiXion,** when there is time for it. [TABLETS.md](userguides/TABLETS.md) tells how, step by step.
4. **Give a tablet or a guest the profile User** in Administration, when its browser is approved. It can then use everything, but not change dashboards, flows or agents, and neither can an agent that it asks. Browsers that are known already keep what they can do. A new browser asks for the profile User from the start.
5. **Deploy your flows again,** one by one. Those from before 2026-12-19 go on as they are, but may do everything. Flows shows a line about it at the top. After a deploy, a flow may do what the one who deployed it may do. Administration shows them under "Flows and agents".
6. **Put a dashboard into a flow.** Add a tile of the kind "A button for flows" or "A text from a flow", and find the dashboard under the devices in Flows.
7. **Try the new look,** if you have not: hide the side bar with Ctrl+B, choose light or dark in Settings at the bottom left, drag a flow into a folder, and drag the corner of a node.
8. **Hold the mouse over a port** of a node in Flows, to see what it is for. Functions and scripts have a field for it, under each port.
9. **Make a shared value** in Flows, with the button "New shared value" at the bottom left. Put it in two flows, and see that the latest change counts.
10. **Let an agent make a flow.** In Chat, open the agent, choose "See them, and make drafts" under Flows, and save. Then write "Help me make a flow that …". It asks before it is deployed. "Help me change this flow", to the right in Flows, begins such a message.
11. **Let an agent make a dashboard.** Restart MiXion first. In Chat, write "Help me make a dashboard for the kitchen, with the lamps and a graph of the temperature". It shows what will be on it, and asks. The agent needs "Things in MiXion" to be more than reading.
12. **Try what is new in Chat,** after MiXion has been restarted: the button with a speaker beside "Hold to talk" reads all answers aloud, the one with a picture sends pictures, and the list beside it chooses how much the model thinks. The last two are only there if the model server says that the model can. The agent has the usual choices.
13. **Choose what is said in one go** in Audio, under "Voices". With OmniVoice, try "The first sentence, then the rest together".

If these have not been done already:

14. **Approve "Speech on the processor" and "OmniVoice"** in Administration. Then open **Audio**, choose "Models", and press Install on each: about 660 MB, 200 MB, 15 MB and 9 GB. If there is a Python with OmniVoice already, give its whole path in the setting "Python" of OmniVoice instead.
15. **Try it** in Audio, under "Try it", then make a voice under "Voices", and talk in Chat with the new button beside the field for messages.
16. **Import the demo flow** in Flows, from [examples/flows/talk-with-an-agent.json](../examples/flows/talk-with-an-agent.json). Choose this browser as the device, and a model on the node Agent, then deploy. The sound of the browser must be turned on in Settings, where the button must talk with the flows. Stop the flow after trying it.
17. **Browsers that are known already** ask for a new permission, to share their microphone and speaker. If Settings or the button in Chat says that it is denied, approve the browser again in Administration.
18. **Approve "Outside agents (MCP)"** in Administration, if programs outside MiXion should use the things in it. Then choose "New outside agent" in Chat, and paste the text that it shows into the program.

## Questions to be answered

None.

## Where we are

Steps 0 to 10 of [PLAN.md](PLAN.md) are built. What is left of the AI proposal, [AI.md](AI.md), is for later. Of step 11, the camera is built, and films wait.

- **MiXion can hear and speak** (DESIGN 14.11 to 14.13): the app Audio, the nodes "Speech to text" and "Text to speech", a button in Chat, voices, and models with priorities. It was tested in a browser with the real models for speech, but the person was a computer voice and the language model was pretended. The first sound came 1.3 seconds after the button was released. It has been used at home since, with a real microphone and Qwen on Seppia.
- **Streams work** (DESIGN 10 and 13.3): text, records, sound and video through the hub, while somebody receives them, and nothing is kept. They can be linked in the Explorer and in flows, and the Recorder keeps `records`. `bun examples/streams.ts` shows how it works, and `bun scripts/load-test.ts` measures it.
- **Cameras in Home Assistant can be watched** (DESIGN 14.5), in the Explorer and on the new node Screen, once they are turned on in the settings. A camera only works while somebody sees it. The real doorbell gives 3 pictures each second this way.
- **Cameras give H.264 and sound straight from the camera** (DESIGN 14.15), with the new plugin Cameras, which reads RTSP itself. Browsers decode the video with WebCodecs, and the sound becomes samples with FAAD2. It was tested in a browser with a pretended camera that sends a test picture and a tone, in the Explorer and on the node Screen. The real doorbell works too, with sound (2026-12-18).
- **A flow can ask an agent, and an agent can use a flow** (DESIGN 14.7): the nodes "Ask an agent" and "Tool for agents". It was tested in a browser with Pi and a pretend model, without the internet and after a restart, but not with a real model.
- **There is a chat app.** It has conversations, agents and cleaning up, and is described in DESIGN 14.7. It was tested with `basic`, the harness without tools, in a browser with Seppia: two windows in the same conversation, stopping, a restart in the middle of an answer, and Seppia turned off.
- **Pi is a plugin** (DESIGN 14.9). Its agents can find, read and change things in MiXion, and use files and commands after a person has said yes. It is configured with Pi's normal files and can extend itself. It was tested in a browser with a pretend model server: a lamp, a command, a tool that it wrote itself, a restart in the middle, and an agent that does not ask. It was also tried with Qwen on Seppia: it used the tools as it should, said so when a lamp was not there, accepted a no, and made itself a tool and a skill that worked.
- **Instructions and skills are files that objects show** (DESIGN 14.7). They are made and changed in Chat, under "Instructions and skills", or in an editor, and are chosen on each agent. Skills that Pi makes itself are there too. It was tested in a browser with the real model.
- **Programs outside MiXion can use it with MCP** (DESIGN 14.10). Each has a token and rules, only reads from the start, and what it has done is shown in Chat. It was tested in a browser with Pi as the program outside, and a pretend model: refusing, asking for more than a minute, giving up, a restart, a new token and removing. It has not been tried with Claude Code or a real model.
- **Agents have rules** for what they may do, and ask people in the chat (DESIGN 14.7). The new permission `system` is needed to let them use files and commands.
- **Nodes have controls** (DESIGN 11.7): a Text box, Show, buttons and a countdown. A type only marks its ports, so plugins can use it too. **A plugin can also show its nodes in its own way** (DESIGN 11.8), which Graph does with D3. It was tested in a browser, also with a faulty control.
- **Graph draws several lines** since 2026-12-18 (DESIGN 11.8): sensors are linked to its in `numbers`, and each line has a name and a colour. They begin with the history from the Recorder, or else from Home Assistant or Energinet, which now answer for it (DESIGN 6.4). It works at home, with both flows.
- **Flows have shared values** since 2026-12-18 (DESIGN 11.9): objects with a type of their own, that any number of flows set and follow. It was tested in a browser, and with two flows and a restart in the tests.
- **An agent can make flows and functions** since 2026-12-18 (DESIGN 11.10), in Chat. It was tested in a browser with Pi and a pretended model: a function that a person tried and saved, and a flow that turned a lamp on after a yes. Qwen on Seppia made 62 of 63 flows and functions right, in a pretended home.
- **The new look is built** since 2026-12-18 (PLAN 11C, DESIGN 11.2 and 14.2): the frame, Settings, folders, icons and colours, and the size of nodes. Types have a field `icon`, and functions and scripts choose theirs in the editor. It was tested in a browser, also as narrow as a phone. Flows are hard to draw there, which is for later.
- **Dashboards can be made and used** since 2026-12-18 (PLAN 11D, DESIGN 14.16 and 14.17), with tiles for objects, values, scenes, graphs and cameras, and groups with scenes. It was tested in a browser with two pretended lamps and a pretended camera, also as narrow as a phone, but not on a real tablet or with real lamps. Since 2026-12-19 each has a type of its own, such as `dashboard.Office@1`, and can be a node in a flow: a button there turned a lamp, and a text showed a temperature.
- **Agents could use flows as ordinary objects** until 2026-12-18, also to deploy them without asking, although the design says never. This was found while the tools for flows were made, and is corrected.
- **Agents and conversations work in flows** (DESIGN 14.7): Text box → Conversation with Basic → Show, with an Agent linked to the conversation. It was tested in a browser with a pretend model server, also after a restart, but not yet with the real Seppia.
- **Seppia is a plugin.** It has the modes `off`, `auto` and `on` (DESIGN 14.6). With `auto`, it starts when somebody asks a question, and stops when it has not been used for 30 minutes. It was tested with the real model, and its files are in [connectors/seppia/](../connectors/seppia/).
- **Other model servers are a plugin too,** "Model servers" (DESIGN 14.8), for LM Studio, Ollama, OpenRouter and others. It was tested in a browser with the real LM Studio, and with a pretend server that needs a key. The first answer from LM Studio came after 14 seconds, while the model was loaded.
- **Models are found automatically.** After a plugin has been approved, its `detect` file looks for values for its settings (DESIGN 14.2). For Seppia it finds the program and the models. It was tested in a browser with the real model.
- **GitHub Copilot and Claude were tried out** with small scripts, which are in [scripts/trials/](../scripts/trials/). Nothing is built for them yet.
- **Data from the version before Pi still works.** Old agents and conversations were opened with the new version in a browser.
- **The tests follow the changes** since 2026-12-17: `bun run check --changed`. The slowest tests were made faster, and the long browser tests have parts. `skills.mjs` and `real-pi.mjs` have not been divided, since they need a real model to be tried.
- **The Recorder could show a gap after the first event or record that followed it.** This was found by a test that sometimes failed, and is corrected. What was recorded before is not changed.
- **Chat reads answers aloud, sends pictures and chooses how much a model thinks** since 2026-12-19 (DESIGN 14.7 and 14.11). It was tested in a browser with Pi and Basic, a pretended language model and the real models for speech. No real language model has seen a picture from it, or been told how much to think.
- **An agent acts for whoever asks it** since 2026-12-19 (DESIGN 12.3, 12.4 and 14.7), which the hub checks. The new permission `edit` is needed to change what something is, and browsers get one of three profiles. It was tested in a browser with Pi and a pretended model: a user, who could not change a dashboard through an agent, and the same one as a developer. Data from the version before was opened with it.
- **A flow has the permissions of whoever deployed it,** and an agent can have permissions of its own, since 2026-12-19 (DESIGN 11.5 and 12.3). It was tested in a browser: a flow whose permissions were ended stopped, and worked again after a deploy, and a user's agent could do more than the user while it had the profile Developer.
- **MiXion makes its own certificate** since 2026-12-19 (DESIGN 12.6), with `bun mixion certificate`. Clients with Bun, OpenSSL and Java accepted it after they got the file. It was tested in a browser on this computer, which continued in spite of the warning, but not on a real tablet.
- **An agent can make and change dashboards** since 2026-12-19 (DESIGN 14.16), after a person has said yes. It was tested in a browser with Pi and a pretended model. A real model has made them in a pretended home, 17 of 18 right, but not yet in a browser or with real devices.
- **The microphone and the speaker of a browser work on every page** since 2026-12-19 (DESIGN 14.11), once they are turned on in Settings. A button among the icons talks with an agent, or with the flows that listen, and a dashboard can have a tile for an agent. It was tested in a browser with pretended models, also as a user on a page as narrow as a phone, but not on a real tablet.
- Everything is committed on `main`, and the full check passes with 1016 tests.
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
26. **The node Screen plays the sound of a camera** in the page that shows it, so it does not take the speaker that a voice uses (2026-12-18, DESIGN 11.8). It is off until somebody presses "Sound off" on the node. A flow that was imported before this needs a link from `audio` of the camera to `audio` of the Screen.
27. **Films, Plex and talking through the doorbell are for later** (2026-12-18).
28. **Graphs have several lines** (2026-12-18). Sensors are linked straight to the Graph, which asks for the history itself, so no history node is needed.
29. **An agent makes drafts of all flows, and to deploy is a tool of its own,** which always asks. It may write functions and scripts, which a person reads and saves. People ask for it in Chat first (2026-12-18).
30. **The new look is like VS Code,** as in the mockup, with flows in folders and a look of our own (2026-12-18).
31. **Dashboards are pages in MiXion,** and not made for one tablet. The layout is a grid or free, and the user who is logged in decides what may be done (2026-12-18).
32. **Shared values are objects of their own,** and the latest change counts (2026-12-18, DESIGN 11.9).
33. **Icons from Phosphor, and a colour for each kind of node** (2026-12-18).
34. **MiXion has its own scenes.** What a slider changes counts until a scene is chosen again, and "Save" keeps it (2026-12-18).
35. **Users and groups are for later** (2026-12-18). Then each person can log in, and each tablet has a user of its own, with a password, and a short PIN for changing the user on a tablet. A domain name can be used for the certificate.
36. **Dashboards may use what modern browsers can do** (2026-12-18).
37. **A person's browser saves the code that an agent has written,** so no harness needs the permission `code` (2026-12-18, DESIGN 11.10).
38. **The large stream of the doorbell waits** until the small one is not good enough (2026-12-18).
39. **Reading aloud can be chosen for each agent and each conversation** (2026-12-19). Only the browser that asked reads the answer.
40. **Protection follows from the profile of the person,** and an agent acts on behalf of whoever asks it, unless something else has been decided for it (2026-12-19). A general user can have an agent use a dashboard, and a developer or an administrator can also have it changed.
41. **How that works** (2026-12-19): `edit` is a permission of its own, browsers get a profile now and users come later, an agent asks before it edits, and some things are closed to all agents. In a flow, the one who deployed it counts.
42. **`qwen4-35b-a3b` is good enough to make flows** (2026-12-19): 62 of 63 were right.
43. **A flow has a mandate from whoever deployed it,** which the hub keeps (2026-12-19). Flows from before go on until they are deployed again. An administrator can give an agent permissions of its own, and end both.
44. **MiXion makes its own certificate** (2026-12-19, DESIGN 12.6), since tablets that are only used at home need no domain name. One file is installed on each. Let's Encrypt can replace it later, see "Waiting for later".
45. **The microphone and the speaker belong to the browser,** and not to the app Audio (2026-12-19). They are turned on in Settings, and a button on every page talks with an agent. A conversation goes on if it was used in the last 10 minutes.
46. **Drawing flows on a phone is for later** (2026-12-19). A computer must have a proper place to work, and a tablet may get one too.
47. **The profile User may create the two nodes for speech** (2026-12-19), since it could not talk with an agent without them.
48. **"New conversation" is beside the answer** that the button to talk shows, and on the tile of a dashboard (2026-12-19). The 10 minutes stay.
49. **Only one voice reads aloud at a time in a browser** (2026-12-19, DESIGN 14.11). An answer goes on when its conversation is opened in Chat, where "Be silent" stops it. Before this, Chat and the button both read the same answer. What is shown beside the button also goes away then, and stays away while the conversation goes on in Chat.
50. **A short guide for users** is in [GUIDE.md](userguides/GUIDE.md) (2026-12-19). It is kept short for now.
51. **MiXion should work with many models** (2026-12-19), so a model need not be measured before it is used.
52. **Pocket 100M works well** at home (2026-12-19), so that task is done.
53. **What is written for users is in [userguides/](userguides/)** (2026-12-19).

## Next tasks, in this order

1. **See how it is to talk with an agent while standing at a tablet,** when one has been set up with [TABLETS.md](userguides/TABLETS.md).

**What was measured about dashboards on 2026-12-19,** with `qwen4-35b-a3b` on Seppia, and six sentences three times each (`bun scripts/dashboard-models`):

- **First, 15 of 18 were right.** "A graph of the temperature" in the kitchen was wrong all three times. Twice, `mixion_find` did not find the sensor "Kitchen air" by "kitchen temperature", since only its out has that name, and the model used another room instead.
- **`mixion_find` now also looks for the whole name of an in or an out** (DESIGN 14.7). After that, 17 of 18 were right, in about 2 seconds each. The last one also had a tile with the temperature now, which nobody had asked for.
- **Flows did not become worse by it:** 63 of 63 were right.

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

What is left for controls and graphs is in PLAN, "Own controls on nodes".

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
- **Run browser tests with `node scripts/agentScripts/run.mjs <names>`.** It makes the copy, and runs them one after the other on 6 threads. Started by hand, they use the whole processor for minutes. Do not run the full check at the same time.
- **The browser tests are in [scripts/agentScripts](../scripts/agentScripts/README.md).** They work in a copy of the repository, also with what is not committed. Windows may remove old files from that copy, so `copy.mjs` installs everything again when some are missing. The long ones have parts, such as `node voice.mjs chat`.
- **`voice.mjs` needs models for speech.** Without `SPEECH_MODELS` it installs them, about 880 MB. Those that were used on 2026-12-19 are in `mixion-speech-models` in the temporary folder, which may be gone. Its part `voices` needs `VOICE_SAMPLE`, of at most 12 seconds. Pocket by Kyutai is only tried if `KYUTAI` tells where its files are, and OmniVoice if `OMNIVOICE` tells where a Python that has it is.
- **A browser is only in the list of nodes in Flows while MiXion is open in it,** and after its sound has been turned on in Settings. It is in a group named `browser-` and some letters. Another browser, or another address of MiXion such as `localhost` instead of a name, is another object, so a node in a flow must be replaced then.
- **A call has at most 1 MB,** which a test with a short sound does not show. Larger things are sent in parts or as a stream.
- **An agent in a flow waits until somebody answers it,** so give it rules that do not ask.
- **LM Studio** answers on port 1234, also when no model is loaded. `/api/v0/models` has more details than `/v1/models`. Ollama is installed, but was not running.
- **Ask before a model is loaded,** in Seppia, LM Studio or Ollama. The graphics card may be used for something else, such as a game.
- **The microphone and H.264 also work when a browser continues in spite of the warning** about the certificate, at least in Edge. This is good for a quick try, but such a browser would also accept a stranger.
- **The TLS library of Bun refuses a certificate for an address** if its root has a list of allowed addresses. MiXion's root therefore only limits names.
- Not tested yet: logins, OpenRouter with a key, chatting through Ollama, the MCP server with a real model, and Linux.

## Waiting for later

Everything with Claude or GitHub Copilot, choosing a licence for MiXion (then check FAAD2 in the connector Cameras, which is GPL-2.0, and the licences of other parts), the review of the API from step 2, registering the names, and the list "Later" in [PLAN.md](PLAN.md).

**Reminder: try MiXion on a real tablet** with [TABLETS.md](userguides/TABLETS.md) (put off on 2026-12-19). Use one tablet first, in Chrome and then in the kiosk browser. To find out: whether the kiosk browser opens MiXion without a warning. An app that shows web pages may not use the file, and then needs a setting in the app, or a certificate from Let's Encrypt.

**A certificate from Let's Encrypt,** if guests or an app need one that everybody trusts (looked into on 2026-12-19). There is a domain name, whose provider has no way for a program to change its records, a static address, and a port can be opened. The choices, with the suggested one first:

1. **Another DNS provider answers for that one record.** A CNAME, added once by hand, points `_acme-challenge.home.<domain>` to a name at a provider that programs can change, such as deSEC. Let's Encrypt follows it. A ready-made program such as `lego` then gets and renews a certificate for `*.home.<domain>`, and MiXion uses the files with `--hostname`, `--cert` and `--key`, as it can today. No port is opened, and nothing must be built. Not tried yet. Later, MiXion could do this itself.
2. **MiXion answers the question itself.** Let's Encrypt asks for a DNS record, `_acme-challenge.home.<domain>`, each time a certificate is renewed. An NS record, added once by hand, can say that the static address answers for that one name. MiXion then has a very small DNS server, on port 53, that only knows this record and only runs during a renewal. It works today, and gives a certificate for `*.home.<domain>`. To find out first: whether the internet provider lets port 53 in.
3. **Port 80, with a file** (HTTP-01). It works today too, but not for `*`, so the names become public. The router must give another answer inside the home.
4. **The permanent record, with Google's authority.** It needs a project at Google Cloud and a key that is used once, within 7 days. Google uses version 01 of the standard, and version 04 has another record.
5. **The permanent record, with Let's Encrypt.** Version 04 of the standard is in its last call, and their server is being changed to it. They have given no date.

Certificates from Let's Encrypt last for 90 days, for 64 from 2027-02-10, and for 45 from 2028-02-16, so renewing by hand is only good for a try.
