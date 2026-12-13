# Start from here

Last updated 2026-12-14. This file tells where the work stopped, and what is next.

**To continue, open Claude Code in this folder and write:**

> Read docs/STARTFROMHERE.md and continue with the next task.

Add your answers to the questions below, or leave them out to use the suggestions.

## Where we are

Steps 0 to 8 of [PLAN.md](PLAN.md) are built. Step 9A, AI chat, has begun. Its proposal is [AI.md](AI.md).

- **Seppia is a plugin.** It can be switched on and off like a lamp. It was tested with the real model, and its files are in [connectors/seppia/](../connectors/seppia/).
- **Pi, GitHub Copilot and Claude were tried out** with small scripts, which are in [scripts/trials/](../scripts/trials/). Nothing is built for them yet.
- Everything is committed on `main`.

## Seppia

It has been approved and set up in the MiXion that is in use, and was running when the work stopped. If it was on, it comes back by itself when MiXion starts. Switch `on` off in the Explorer to free the graphics card.

To set it up from the start:

1. Start MiXion with `bun mixion start`, and open http://localhost:7400.
2. Approve **Seppia** under **Administration**, and fill in:

   | Setting | Value |
   |---|---|
   | Model | `D:/AI/models/Qwen4/Seppia/Qwen4-35B-A3B/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf` |
   | Context | `256000` |
   | Other options | `--drafter mtp --quant kv=seal2 --embed-host` |

3. Open Seppia in the Explorer, and turn on `on`. It is ready after about 10 seconds, and uses about 20 GB of the graphics card.

## What was decided last

1. **Skills and instructions are files** in the data folder. Objects show them, and can edit them. Other folders can be added.
2. **An agent may use the harness's own tools** for files and commands, but asks each time unless that is changed for the agent. The new permission is `system`.
3. **Old conversations are removed** after 30 days, but the time can be changed. A session manager, which is also a node, takes care of it.
4. **Model servers start when they are needed** and stop when they are not used, as a setting.
5. **New: models are found automatically,** to fill in what is missing in the settings.
6. **Local models first.** OpenRouter may be used for tests. Logging in to GitHub Copilot and Claude waits.

## Next tasks, in this order

1. **Find models automatically** (AI.md, section 3), so that nobody has to type the three values above. First for Seppia: its program, model files, and the longest conversation.
2. **Start and stop Seppia automatically.**
3. **More model servers:** LM Studio, Ollama, OpenRouter and others with the same format. The settings of a plugin cannot hold a list of any length yet, which this needs.
4. **A conversation without tools, and the session manager.**
5. **A chat app.** This is the first thing to show and try.

After that come Pi, then GitHub Copilot, then Claude.

## Questions

The suggestion is used if you do not answer.

1. May the Host run a small program from an approved plugin to find values for its settings? **Suggestion: yes.**
2. Should Seppia also stop by itself when you turned it on by hand? **Suggestion: no,** only when it started by itself.
3. If you turned Seppia off by hand, may a question start it again? **Suggestion: no,** since you may need the graphics card.
4. One session manager for everything, where an agent can have its own number of days? **Suggestion: yes.**

## Good to know

- **Tests must not disturb the MiXion that is in use** on ports 7400 and 7420, or the folder `data/`. Use ports 7495 to 7499, `--data` with an empty folder, and the variable `MIXION_KEYS`.
- **No real device is controlled** in tests without asking first, and no login or key is used.
- **A session must not start without its tools.** In a trial, a model that could not reach ours wrote a file instead, and said that the lamp was on.
- **Models send values of the wrong type,** such as `"True"`. Our tools must convert or refuse them.
- **LM Studio** answers on port 1234, also when no model is loaded. `/api/v0/models` has more details than `/v1/models`. Ollama is installed, but was not running.
- Not tested yet: logins, OpenRouter, chatting through LM Studio or Ollama, Claude with a real model, and Linux.

## Waiting for later

Trying a phone with a certificate, the review of the API from step 2, registering the names, and the list "Later" in [PLAN.md](PLAN.md).
