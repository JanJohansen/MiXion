# Audio and voice

A part of the [design](../DESIGN.md), which tells where each section is.

### 14.11 Audio and voice

The app Audio has the voices, and what turns speech into text and text into speech. It is one of our own apps, and its program offers the node types. The microphone and the speaker of a browser belong to the page around the apps (14.2).

**A browser is an object,** once somebody has turned that on in Settings, in that browser. While MiXion is open in it, on any page, it is an `AudioStation@1`, with the output `audio` from its microphone and the input `audio` for its speaker. A flow uses it like any other object.

- **It is turned on once for each browser,** and has a name, such as "Tablet in the kitchen", and a volume. The browser remembers all three. It also asks for the microphone then, so that it does not have to later.
- **If MiXion is open in two tabs,** the first one has the station. The other one takes over when the first is closed.
- **An app that is opened alone,** at an address such as `/apps/audio/`, has no station, since the page around it is not there.
- **Browsers are silent until somebody has pressed something** on the page, also after it has been loaded again. The page says so if audio comes before that.

**How it works:**

- **Push to talk:** audio is sent only while somebody holds the button. The first frame has `start` and the last has `end`, so nobody has to guess when a sentence is over.
- **The microphone is on only when it is used.** It is turned on by the first press, and off 30 seconds after the last one, or at once when nobody receives the audio. Browsers allow it only on `localhost` or with a certificate (12.6).
- **Pressing the button interrupts.** The speaker is silent at once, and the event `speechStarted` of "Speech to text" can be linked to `stop` of "Text to speech", and to `stop` of the session. Then the agent also stops its answer, and forgets the questions that wait, so that it is ready for what is said now (14.7). Without the second link, it writes the rest of its answer first.

**Two node types** do the work, in flows, in Chat and for the button on every page:

- **Speech to text:** takes audio, and has the event `transcribed` with the text, which fits `send` of a session.
- **Text to speech:** takes a stream of text, such as `writing` of a session, or the call `say`. It begins with the first sentence while the rest is being written. Code is left out, and signs for headings and bold text are not read. Audio is sent at most 400 ms before it is heard, so `stop` works with any speaker.

**What is said in one go** is the choice `divide` of "Text to speech". Models begin anew each time, so a noise that a model puts before its first word comes as often as that. `divide` of the object `Voices@1` is the usual choice, and is made in Audio, under "Voices".

| Choice | What happens |
|---|---|
| `sentences` | Each sentence by itself, and the first may end at a comma. Speech begins early, and follows a text that is being written. It is used if nothing is chosen. |
| `first` | The first one by itself, and then the rest together. If more is still being written when only 1.5 seconds are left to hear, what is complete is said, so that nobody waits. |
| `all` | Everything together. Nothing is heard until all of it has been written. |

At most about 400 letters are said in one go, since OmniVoice divides a longer text by itself. The older Pocket (14.12) always divides a text into sentences.

`examples/flows/talk-with-an-agent.json` is a flow with both, and can be imported in Flows. A model must then be chosen on its agent.

**In Chat,** a button beside the field for messages does the same without a flow. The page makes the same two nodes for itself, which are removed when it is closed. What is said is sent as a message, and the answer is read aloud. Pressing the button also stops the answer in the session that is shown. "Be silent" only stops the voice, and the rest can be read.

**On every page,** a button with a microphone is among the icons of the apps, once the microphone has been turned on. Somebody holds it and speaks, and the answer is read aloud and shown beside it. Settings tells what it talks with:

- **An agent,** which is the first one unless another has been chosen. The same session goes on if the last question or answer was less than 10 minutes ago, and otherwise a new one begins. "New session" beside the answer begins one at once. A short press on the microphone shows the answer again, so this can be done before anything is said. All of them are in Chat too, with a link to the one that is shown. When it is opened there, or somebody goes on with it there, the button does not show the answers any more. If the agent asks for something, such as permission to turn on a lamp, the answers are buttons there. A function or a script can only be answered in Chat, where the code can be read.
- **The flows that listen to this browser.** The audio then goes to whatever the station is linked to, and the page starts no session. Only one of the two hears what is said, so that nobody answers twice.

A dashboard can have such a button too, with an agent of its own (14.16). Chat, that tile and the button on every page each make their own two nodes, which are removed when the page is closed.

**Only one of them reads aloud at a time,** in all pages of one browser. The one that was used last reads, and the others are silent and stop following their session until they are used again. When a session is opened in Chat while its answer is being read, the voice goes on, and "Be silent" in Chat stops it too. This does not concern flows, which use the station.

**Which answers are read aloud** is decided by the input `readAloud` of the agent: those to what somebody has said, which it is from the start, all of them, or none. The button with a speaker beside "Hold to talk" turns all of them on or off for one session, which remembers it. An answer is only read aloud in the browser that asked, so that a tablet on a wall does not begin to speak because somebody types on a phone. Each answer also has a small button that reads it aloud.

**Audio models are objects.** There are three kinds: `SpeechToTextModel@1`, `TextToSpeechModel@1` and `NoiseSuppressionModel@1`, which removes noise. All of them extend `AudioModel@1`. Any plugin can share one, and both node types use what is there. The call `clean` of `Voices@1` uses the best one, for a page that makes a voice.

- **The one with the highest `priority` that is ready is used.** If a better one is not ready, it is started for the next time, so nobody waits for it. If one fails, the next one says the same sentence. A node can also be told to use a certain model, and then waits for it.
- **`mode`** is `off`, `auto` or `on`, as for Seppia (14.6). With `auto`, a model stops when it has not been used for `stopAfter` minutes.
- **`priority` and `mode` are inputs,** so a flow can change them, such as turning off a model on the graphics card while a game runs. People set them in Audio, under "Models".
- **`install`** gets what the model needs from the internet. This can be several GB, so a person starts it, and `needs` tells first what it gets and from where. It needs the permission `system`.

**Voices are objects too.** A `Voice@1` is a sample of 3 to 12 seconds, the text that is said in it, which may be empty, and settings for each model. The same voice therefore works with all models, also with one that is added later. They are made in Audio, from the microphone or a file, and the text is written by "Speech to text".

- **They belong to the app and not to a node,** since Chat and several flows use the same ones. Each node can choose a voice, and `voice` of the object `Voices@1` is the usual one.
- **Each model tells what can be set for it,** in its output `settings`. The app shows fields for that, and knows no model.
- **A model can keep what it has learned from a sample,** so that it begins to speak earlier. It does so when a voice is made or changed, and when it starts.
- **A sample must have whole sentences.** If it stops in the middle of one, its last word can come into everything that is said. The app warns about it.
- **The text may be empty.** Only OmniVoice uses it, and it then works from the audio alone, such as for a sample in a language that Parakeet cannot write. Without a text, OmniVoice would load Whisper to write it, so it is given an empty one instead. How well this works has not been measured.
- **A sample is cleaned when a voice is made:** noise is removed, and the level of speech is evened out to -20 dBFS, with at most -1 dBFS for the loudest part. Pauses are not counted, and it is raised at most 20 times.
- **Noise is removed by DPDFNet if it is installed** (14.12), and otherwise by RNNoise, which is in the page. With RNNoise, a soft noise between two sentences could remain, and OmniVoice then put it before nearly everything that it said. DPDFNet removed it. Both can be chosen when a voice is made, so that they can be compared. The page sends 5 seconds at a time, with the second before them, since a call has at most 1 MB. It takes about 0.7 times as long as the recording, and one of more than 60 seconds is always cleaned by RNNoise.
- **Two sliders** tell how much of the result is used, and how much quieter it becomes where nobody speaks, such as between words. RNNoise tells for each 10 ms how likely it is that somebody speaks, also when DPDFNet removes the noise. Only 30 ms beside speech is kept as it is, so that gaps between words are reached too. A noise there would come into everything that the voice says. The result can be heard first. Speech that a model makes is not changed, since that would have to wait for all of it.
- **They are files,** in `plugins/audio/voices` in the data folder. A voice that is removed goes to a trash folder beside it.

**Between the nodes and a model,** requests go directly by HTTP, only on the same machine, and with a token from the call `token`:

| Request | Content |
|---|---|
| `POST /hear` | a WAV file; the answer is `{ text }` |
| `POST /clean` | a WAV file; the answer is a WAV file with one channel, without the noise |
| `POST /speak` | `{ text, voice: { id, text, settings } }`; the answer is samples of 16 bits while they are made, with the rate in the header `x-sample-rate` |
| `PUT /samples/<id>` | the sample of a voice as a WAV file, after `/speak` has answered 409 because it does not have it |
| `POST /learn` | the voice, so that it is ready before it is used |

`packages/speech` has all of this, also how files are fetched and checked, and for models in Python: the model runs in a process of its own, which gets its work through standard input. When it crashes or is stopped, the plugin goes on.

**Nothing that is said is kept.** The audio is forgotten when the text has been written. The text is kept only where it is sent, such as in a session.

**Measured** on one machine, with a short question, a model that answers at once, and OmniVoice: the first audio came 1.3 seconds after the button was released. Writing the text took 0.25 seconds, and the first sentence about 0.65. With a model on the processor, it was 0.8 seconds with Pocket 100M (14.14), and 1.8 with the older Pocket (14.12).

**Not yet:** other languages than English, microphones and speakers without a browser, a word that wakes it, and knowing who speaks.

### 14.12 Speech on the processor

The connector `sherpa` has three models that need no graphics card. All of them run with [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) in Bun.

- **Parakeet** (`parakeet-tdt-0.6b-v2`) turns English speech into text. A question of a few seconds takes 0.1 to 0.3 seconds. It was chosen after comparing four models with the same ten clips: one other was as fast with more mistakes, and one had fewer mistakes but was ten times slower.
- **Pocket** turns text into speech with any voice, about 2.5 times faster than it is heard. The first audio comes after 0.6 to 1.3 seconds, since this version of it gives a sentence only when it is complete. Its samples begin with 350 ms of silence, which the connector adds. With 90 ms, it often lost the first word: it was right in 9 of 25 sentences, and in 24 of 25 with 350 ms.
- **DPDFNet** (`dpdfnet8_48khz_hr`) removes noise from samples of voices (14.11).

They are about 660, 200 and 15 MB. The first two may be used freely if the makers are named (CC-BY-4.0), and DPDFNet has the licence Apache-2.0. The addresses and checksums of the files are fixed in the connector. They can be in a folder of their own, which is a setting.

### 14.13 OmniVoice

The connector `omnivoice` turns text into speech on an Nvidia graphics card, with [OmniVoice](https://github.com/k2-fsa/OmniVoice). It sounds better than Pocket. **The model may not be used commercially.**

- **It runs in Python.** The connector can install its own, with fixed versions, which is about 9 GB. A setting can choose a Python that has it already.
- **It starts by itself only if the card has room:** 6 GB free, and at most 60% busy. Otherwise Pocket speaks, and `error` tells why. With the mode `on` it always starts. It uses about 5 GB, and is ready after 12 seconds.
- **The time depends on the steps,** and hardly on how long the sentence is: 0.4 seconds with 8 steps and 0.7 with 16, on an RTX 4090. Each voice has its own number of steps, and 12 is used if nothing is chosen.
- **What it has learned from each voice is kept** beside the sample, so a voice is ready after a few milliseconds.

### 14.14 Pocket by Kyutai

The connector `kyutai` turns text into speech with [Kyutai's own program](https://github.com/kyutai-labs/pocket-tts) for Pocket, on the processor. It begins to speak much sooner than Pocket in 14.12, since it gives audio while it makes it, and its models are newer.

| Model | Priority | Size | First audio | Faster than it is heard |
|---|---|---|---|---|
| Pocket 100M | 50 | 219 MB | 0.1 seconds | 3 to 4 times |
| Pocket 18M | 45 | 112 MB | 0.04 seconds | 12 to 15 times |

- **They are two objects,** so somebody can compare them in Audio, turn one off, and install only one.
- **To copy a voice, Kyutai asks for an account** at Hugging Face that has accepted [the terms](https://huggingface.co/kyutai/pocket-tts). A token from it is a secret setting of the plugin. Then the models are installed again in Audio, if they were installed without it.
- **Without a token,** it only has the voice Alba. It then refuses to speak with one of our voices, instead of using another one, so the next model does it.
- **The connector gets all files itself,** and the program never sees the token or the internet. The token is only sent to `huggingface.co`. The files have fixed versions and are checked. Hugging Face does not tell the checksum of the files with terms, but the id that Git has for them depends on it, and that is checked instead.
- **A voice is worked out once,** when it is made or changed, which takes 1 to 2 seconds. The result is a file of about 5 MB beside the sample.
- **The program has an address of its own** on the same machine, at a port that the system chooses, and without a token. Only the connector uses it, but others on the machine could let it speak too. It stops with the connector.
- The program has the licence MIT, and the models CC-BY-4.0. A voice may only be copied if its owner has said yes.
