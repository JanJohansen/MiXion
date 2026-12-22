# Model providers

A part of the [design](../DESIGN.md), which tells where each section is.

### 14.6 Seppia

The connector `seppia` runs the model provider Seppia on the machine that MiXion runs on, and shares it as `plugin-seppia/server`. While it runs, it fills most of a graphics card, so it can start when it is needed and stop when it is not used.

**`ModelProvider@1`** is the standard type for everything that answers requests to AI models: `models`, the `format` of the requests, `openai` or `anthropic`, the `url`, the `error` if it does not work, and a `warning` if it works but people should know something. Its call `prepare` is made before a question. It starts the server if that is needed, and returns `isReady`. Since a call may only take 30 seconds and a large model can take longer, it returns after at most 20 with `isReady: false`, and is then called again. It fails if the server cannot or may not start. If `needsToken` is true, requests need the header `authorization: Bearer …` with a token from the call `token` (14.8).

`seppia.Server@2` extends it, and adds the inputs `mode` and `stopAfter`, the outputs `status`, `outside`, `busy`, `waiting` and `speed`, the event `line` with what the program writes, and the call `restart`.

| `mode` | Meaning |
|---|---|
| `off` | it never runs, also when somebody asks a question, so the graphics card is free. `prepare` fails |
| `auto` | it starts when `prepare` is called, and stops when it has not been used for `stopAfter` minutes |
| `on` | it always runs |

- **`auto` is the mode from the start,** with 30 minutes. With 0 minutes, it starts when it is needed and does not stop by itself.
- **Everything that uses it counts,** also programs that are not connected to the hub but know its address. It never stops by itself in the middle of an answer, but `off` stops it at once.
- **The hub remembers the mode.** With `auto`, it does not run after a restart until somebody asks a question.
- It is not a `Switchable`, since a switch beside the mode could contradict it. A flow sets `mode`.
- **A model that is too large can be extremely slow.** Seppia keeps what does not fit on the graphics card in the ordinary memory, but the card can still become so full that Windows moves data in and out of it all the time. One model of 38 GB gave 1 token per second, where one of 32 GB gave hundreds. The `warning` therefore says so when the last answer had fewer than 5 tokens per second and the card is full. An answer that was stopped counts too.

**Settings:** the model, which is a file or a folder, the program, the context length, the port, other options as on the command line, and folders with models. Only the model is needed. Without the others, Seppia chooses what fits the graphics card.

**It finds the program and the models** (14.2):

- The program is found in PATH, or where Seppia is usually installed.
- Models are `.gguf` files in the usual folders of LM Studio, Hugging Face and llama.cpp, in the folders that have been added to the settings, and in the folder of the chosen model. It never searches a whole disk.
- The name, size and context length are read from the files. A model in several files is shown once, and files that only help a model, such as those for pictures, are left out.
- Seppia can only run some kinds of models. The others are shown with a warning, since a newer Seppia may run them.
- The size is shown without saying whether it fits, since Seppia can keep a part of a model in the ordinary memory. A model of 32 GB works on a graphics card with 24 GB.
- Models in Ollama are not looked for, since their files have no `.gguf` in their names. A folder with Safetensors must be typed.

**Running it:**

- **`status` is `running` when it can answer,** and `starting` while the model is being loaded.
- **If something else has started Seppia on the same port,** that one is used. It is never stopped by MiXion, and `outside` tells why.
- **It never outlives MiXion,** even if MiXion or the connector is killed, since it would keep the graphics card full.
- **If it fails** after it has worked for a minute, it is started again, with longer and longer waits. With `auto`, the next question starts it instead. If it fails before that, something is wrong with the settings, and `error` has the last line it wrote.
- **Only programs on the same machine can reach it,** and web pages cannot, unless the options say otherwise. It has no key, so every program on the machine can use it.

### 14.8 Model providers

The connector `models` uses model providers that run already: LM Studio, Ollama, OpenRouter, and others with the same format as OpenAI. Each server in its settings has a name, an address, perhaps a key, and perhaps the only models that should be shown. It is shared as a `ModelProvider`, such as `plugin-models/openrouter`.

- **LM Studio and Ollama are found** while they run, at their usual ports. OpenRouter can be added with a button, and needs a key.
- **The models come from the server's own list.** LM Studio, Ollama and OpenRouter also tell which models can see pictures, and which cannot answer questions. Those are left out. They also tell how much a model can be told to think: OpenRouter and the newer LM Studio and Ollama with the exact levels, and an older Ollama only that it can. A server that tells nothing has models without pictures and levels in MiXion, also if they could use them. Ollama does not tell the context length, so `context` is 0. The same is true of LM Studio until a model is loaded, since it can load one with much less than the model's own limit.
- **The list is read every 15 seconds** from a server on the same machine, and every 10 minutes from others. A server that does not answer has an `error` and no models until it is there again.
- **It does not start or stop a server.** LM Studio and Ollama load a model when a question needs it, and have their own settings for when it is removed. Two large models seldom fit on one graphics card, also when one of them is in Seppia. MiXion does not keep them apart yet.

**Keys stay in the connector.** A harness is often a program made by others, so it does not get the key:

- The `url` of a server with a key is a small gateway in the connector, which puts the key into each request. It can only be reached from the same machine, and only passes on what is needed to use models, and not, for example, what shows an account.
- It needs a token from the call `token`, which works until it has not been used for an hour. Whoever has `use` for the `ModelProvider` can get one.
- The key is only sent to the address in the settings, also if the server points to another one. There is a `warning` if it is sent to another machine without encryption.
