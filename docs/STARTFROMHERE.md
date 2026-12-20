# Start from here

**When something is finished, write `/wrapup` in Claude Code.** It cleans up, compares this file with what was done and corrects it, runs the full check, commits, and pushes `main` to GitHub. Then it shows what it has checked. The steps are in [wrapup](../.claude/skills/wrapup/SKILL.md), which other agents can follow too. A new session must be able to go on from this file alone.

**To continue, write `/clear` or open Claude Code in this folder, and write:**

> Read docs/STARTFROMHERE.md and continue with the next task.

**Is this file up to date?** `git log $(git log -1 --format=%H -- docs/STARTFROMHERE.md)..HEAD` shows the commits after it was last changed. If there are any, somebody forgot `/wrapup`, so read them first.

Last updated 2026-12-20. [README.md](README.md) tells what is in the other documents.

## Where the work stopped

- **Built and used at home:** devices, flows, the Recorder, agents in Chat, voice, graphs, and the doorbell with video and sound. Since 2026-12-19 also a tablet with Android, with MiXion's own certificate, talking with an agent, and MiXion as an app.
- **Built in the last days, and hardly used yet:** the new look, shared values, flows and dashboards that an agent makes, dashboards with scenes, permissions that follow the person who asks, and certificates from Let's Encrypt.
- **Built last:** the second version of the look, the **Workbench v2**, see [design/look.md](design/look.md). It is in all apps except the canvas of Flows, and dashboards keep their own sizes. New with it are Ctrl+K, which finds everything, an overview in the Explorer, and plugins that are one line each until they are opened. It has been tried in browser tests, and not yet used at home. The panels on dashboards, and the slider that turns a lamp on and off, have not been used with real lamps either.
- **Nothing is half finished.** Everything is committed on `main` and pushed, the full check passes with 1041 tests, and no test is running.

## Next tasks, in this order

1. **A new look for dashboards,** made for tablets and touch, and not as dense as the other apps. First a mockup to agree on, then [design/dashboards.md](design/dashboards.md), and then the code. See [PLAN.md](PLAN.md).
2. **Use the tablet in the kitchen.** It is let in, has the certificate, and has talked with an agent. MiXion is an app on it. The dashboard has been tried in a pretended kitchen, at the size of the tablet and with touch (`tablet.mjs`). Left is the real one, which the user makes: a group with the lamps and a scene, and a dashboard with the group, the temperature, the humidity and an agent, and maybe a panel with a slider for each lamp, see the [guide](userguides/GUIDE.md). Then maybe a kiosk browser, see [PLAN.md](PLAN.md).

Then choose from [PLAN.md](PLAN.md).

## For the user, once

1. **Restart MiXion,** if it says that there is a new version, and **approve Pi again** in Administration. It asks for a permission to act for whoever asks. Until then, its agents do not answer.
2. **Turn on the microphone and the speaker** in Settings, in each browser that flows use or that you want to talk with. A flow that speaks in a browser is silent until then. If it is denied, approve the browser again.
3. **Deploy your flows again,** one by one. Those from before 2026-12-19 may do everything. After a deploy, a flow may do what you may do.

The rest of what could be tried is in the [guide](userguides/GUIDE.md) now.

## Questions to be answered

1. Is the order of the next tasks right? The new look for dashboards was put before the tablet in the kitchen together with the Workbench v2.

A reverse proxy and Let's Encrypt wait until they have been explained and there is time, see the [plan](PLAN.md).
