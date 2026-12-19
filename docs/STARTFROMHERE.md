# Start from here

**To end a day's work, write this in Claude Code:**

> Sum up, clean up and prepare to continue later. Especially startfromhere.md. Include this latest instruction. Then push. - ready to resume from scratch.

It then checks that nothing from its tests is still running, removes what they have left behind, commits what is finished, brings this file up to date with this instruction at the top, and pushes `main` to GitHub. A new session must be able to go on from this file alone.

**To continue, open Claude Code in this folder and write:**

> Read docs/STARTFROMHERE.md and continue with the next task.

Last updated 2026-12-19. [README.md](README.md) tells what is in the other documents.

## Where the work stopped

- **Built and used at home:** devices, flows, the Recorder, agents in Chat, voice, graphs, and the doorbell with video and sound.
- **Built in the last days, and hardly used yet:** the new look, shared values, flows and dashboards that an agent makes, dashboards with scenes, permissions that follow the person who asks, certificates for tablets, also from Let's Encrypt, and a button on every page to talk with an agent.
- **The documents were divided on 2026-12-19,** so that a session only reads what it needs.
- **Nothing is half finished.** Everything is committed on `main`, the full check passes with 1027 tests, and no test is running.

## Next tasks, in this order

1. **Use the tablet in the kitchen.** It is let in, has the certificate, and has talked with an agent. Left: a dashboard on it, with a scene and the temperature, and a kiosk browser, see [PLAN.md](PLAN.md).

Then choose from [PLAN.md](PLAN.md).

## For the user, once

1. **Restart MiXion,** if it says that there is a new version, and **approve Pi again** in Administration. It asks for a permission to act for whoever asks. Until then, its agents do not answer.
2. **Turn on the microphone and the speaker** in Settings, in each browser that flows use or that you want to talk with. A flow that speaks in a browser is silent until then. If it is denied, approve the browser again.
3. **Deploy your flows again,** one by one. Those from before 2026-12-19 may do everything. After a deploy, a flow may do what you may do.

The rest of what could be tried is in the [guide](userguides/GUIDE.md) now.

## Questions to be answered

None. A reverse proxy and Let's Encrypt wait until they have been explained and there is time, see the [plan](PLAN.md).
