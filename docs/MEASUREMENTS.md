# What was measured, and what it taught

All on one machine, with an i9-10900K and Windows, if nothing else is said. Measure again before something is decided by an old number.

| What | Result | Again with |
|---|---|---|
| a call through the hub | 0.3 ms, and 99% under 2 ms, also while 5,000 values a second are recorded | |
| 300 clients, 30 streams, 200 views | no frames lost, see [DESIGN 10](design/streams.md) | `bun scripts/load-test.ts` |
| flows that a model makes | 62 of 63 right, and 61 to 63 before | `bun scripts/flow-models` |
| dashboards that a model makes | 18 of 18 right, and 16 and 17 before | `bun scripts/dashboard-models` |
| from releasing the button until the first audio | 0.8 s with Pocket by Kyutai, 1.8 s with the older Pocket | `voice.mjs` |

## Models that make flows and dashboards

Both with `qwen4-35b-a3b` on Seppia, on 2026-12-19, with each sentence three times. A check tries what the result does in a pretended home, where a day passes in a moment.

**Flows:** 21 sentences, in about 4 seconds each. First 61 of 63 were right. Two mistakes told something about MiXion:

- A Delay after a button only worked the first time, since the same value again is no change.
- A script that only looks at the time when a value changes never notices that time has passed.

The skill now tells about both, and the node Delay about the first. After that, 62 of 63 were right. That alone could be chance, but the flow with the button was right in 3 of 3, and in 2 of 4 before.

**What was measured about dashboards on 2026-12-19,** with `qwen4-35b-a3b` on Seppia, and six sentences three times each (`bun scripts/dashboard-models`):

- **First, 15 of 18 were right.** "A graph of the temperature" in the kitchen was wrong all three times. Twice, `mixion_find` did not find the sensor "Kitchen air" by "kitchen temperature", since only its output has that name, and the model used another room instead.
- **`mixion_find` now also looks for the whole name of an input or an output** (DESIGN 14.7). After that, 17 of 18 were right, in about 2 seconds each. The last one also had a tile with the temperature now, which nobody had asked for.
- **Flows did not become worse by it:** 63 of 63 were right.

**The new terms did not make the model worse.** Both were measured again on 2026-12-22, after step 2 of the [refactoring](REFACTORING.md), with `Qwen4-35B-A3B-abliterated-UD-IQ4_XS` on Seppia and a context of 32,768 tokens. Of the flows, 61 of 63 were right, and of the dashboards 16 of 18. None of the four mistakes came from a term that the model had misunderstood. The four sentences were then tried ten times more each:

| Sentence | Wrong with the new terms, of 13 | Wrong with the code from before (`7b7407f`), of 20 |
|---|---|---|
| flow `difference` | 1 | not tried |
| flow `no-garage` | 1 | not tried |
| dashboard `kitchen` | 2 | 2 |
| dashboard `no-camera` | 4 | 8 |

- **The model often makes a dashboard although the home has no camera.** It says that there is no camera, and then makes a dashboard with other things near the door. Three tries of each sentence are too few to see this, since all three can be right by chance.
- **A model may send only the missing part after a refused draft.** In `difference`, `flow_draft` refused a link to a node that was not there. The model then sent a draft with only that node and one link, which replaced the rest. That draft had no errors, and was deployed.

**The descriptions did not make the model better or worse.** Both were measured again on 2026-12-22, after step 4, with the same model and context. Again, 61 of 63 flows and 16 of 18 dashboards were right. The three sentences that went wrong were then tried ten times more each:

| Sentence | Wrong after step 4, of 13 | Wrong after step 2, of 13 |
|---|---|---|
| flow `difference` | 1 | 1 |
| flow `heater` | 1 | not tried more than 3 times |
| dashboard `no-camera` | 5 | 4 |

- **Both wrong flows lacked links, and the model was not told.** In `heater`, `flow_draft` refused a link, and the model then sent a draft with only the corrected link. In `difference`, the model left out all links, and believed that it had sent them. Each time, the answer was that the draft has no errors, and the flow was deployed. What could be done is in [PLAN.md](PLAN.md), under Agents.

**Sessions and harnesses did not make the model worse.** Both were measured again on 2026-12-22, after step 5, with the same model and context. Of the flows, 62 of 63 were right, and of the dashboards 18 of 18. Only the flow `washing-machine` went wrong. It was then tried more times, also with the code from just before step 5 (`72d5a0f`):

| Sentence | Wrong after step 5, of 13 | Wrong before step 5, of 20 |
|---|---|---|
| flow `washing-machine` | 3 | 4 |

- **A script that forgot `.value` did nothing, and no error was reported.** Two of the three wrong flows after step 5 had a script that compared an input itself with a number, such as `ins.power < 5` instead of `ins.power.value < 5`. The comparison was always false. Since then, this is an error of the node, which `flow_deploy` also tells the model (DESIGN 11.4). The sentence has not been measured again.
- **The third wrong flow used a Delay,** which also passes on a drop in power that only lasts a minute. The power had to stay low for two minutes.

**The browser tests `real-pi` and `skills` were read after step 5,** since they only fail if they cannot go on. All answers in `skills` were right. `real-pi` was run twice with a context of 32,768 tokens. All ten messages were answered in the second run. In the first run, the session became larger than the context while Pi made a tool for itself. That turn ended with "Done.", and the three messages after it failed. The code that caused this was older than step 5. It was corrected on the same day (DESIGN 14.9), and tested with a pretended model that gives the same error as Seppia.

## Models on the graphics card

- **The model must fit the card.** With a context of 256,000 tokens, `Qwen4-35B-A3B-UD-IQ4_XS` (32 GB) gave about 300 tokens per second, and one of 38.5 GB gave 1, since the card became full. Chat shows the speed, and warns when this happens.
- **The same model was much slower in LM Studio** on 2026-12-22: about 10 tokens per second, against about 300 in Seppia. It was loaded with a context of 98,304 tokens for three requests at a time, and did not fit the card.
- **OmniVoice and Qwen 35B on the same card** work together, but very slowly (2026-12-17).
- **The first answer** came after 10 to 20 seconds with Seppia, and 14 with LM Studio, while the model was loaded.

## How soon a voice begins

**Where the time goes,** measured on an i9-10900K: Pocket, which also copies voices and only needs the processor, gives its first audio when nearly the whole sentence is made. That took 0.7 seconds for a short sentence and 1.6 for a long one, and more than two threads helped little. MiXion has the model from January 2026, with the library sherpa-onnx.

**Kyutai's own program** (pocket-tts 3.3.0, for Windows and Linux) was tried on the same machine on 2026-12-17, on the processor alone and with a voice that comes with it:

| Model | First audio | Faster than it is heard |
|---|---|---|
| the older Pocket | 675 to 1580 ms | 2.7 times |
| `english` | 88 to 104 ms | 3.3 to 3.8 times |
| `english`, quantized | 60 to 105 ms | 6 times |
| `english_18m_2026-10` | 36 to 42 ms | 12 to 15 times |
| `english_7m_2026-10` | 28 to 38 ms | 13 to 16 times |

## What removes noise from a voice

**Where the "k" comes from, found on 2026-12-18.** A recording that is used at home has a soft sound between its first two sentences. OmniVoice read 60 sentences with each version of it:

| Sample | Sentences with a sound alone before the first word | How loud it is | First word after |
|---|---|---|---|
| cleaned with RNNoise | 49 of 60 | -20 dB | 0.63 s |
| the same, with the soft sound cut out | 21 of 60 | -33 dB | |
| cleaned with DPDFNet | 14 to 19 of 60 | -33 dB | 0.23 to 0.29 s |

In a text of five parts, it came this many times:

| What is said in one go | With RNNoise | With DPDFNet |
|---|---|---|
| each sentence | 3.6 | 0.7 |
| the first, then the rest | 1.8 | 0.2 |
| everything | 0.6 | 0 |

- **The older Pocket also became better.** With five cuts of the same recording, it said 50 of 50 sentences right when DPDFNet had cleaned them, and 40 with RNNoise. Both had the 350 ms of silence.
- **The words were as clear in all three ways,** and the first audio came after 0.6 seconds in each of them when the whole text was there already.
- **The text of the sample should be there for OmniVoice.** Without it, 39% of the words were wrong with this recording.

**Models for removing noise, compared on 2026-12-18.** Breaths, mouth sounds, clicks, hum and a faint voice were put between the words of 12 recordings, 30 dB under the speech. Then Pocket copied voices from some of them.

| Model | Size, licence | Between words in a copied voice, against RNNoise | Change of clean speech, 0 to 8 kHz | Work for 1 second of audio, 4 threads |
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

## Harnesses made by others

Pi, GitHub Copilot and Claude were tried before anything was built. All three use the model provider they are given, use our tools, and wait 100 seconds for a person. The table is in [archive/AI.md](archive/AI.md), section 2, and the scripts are in [scripts/trials](../scripts/trials/README.md).

- **An agent that lacks a tool may pretend.** Without our tools, Qwen wrote a file called `lamps.json`, and answered that the lamp was on. An answer therefore never begins without the tools.
- **Models send values of the wrong type,** such as `"True"` instead of `true`. What is clear is converted.

## What tests have taught

- **Agents could deploy flows without asking** until 2026-12-18, although the design said never, since a flow is an ordinary object. So try what an agent must not do, also through the general tools.
- **The Recorder could show a gap that was not there,** which a test that sometimes failed had told about. Look into such a test, and do not only run it again.
- **Two voices read the same answer** when a session was opened in Chat. What only one may do in a browser must be agreed on between its pages.
