# Start from here

**When something is finished, write `/wrapup` in Claude Code.** It cleans up, compares this file with what was done and corrects it, runs the full check, commits, and pushes `main` to GitHub. Then it shows what it has checked. The steps are in [wrapup](../.claude/skills/wrapup/SKILL.md), which other agents can follow too. A new session must be able to go on from this file alone.

**To continue, write `/clear` or open Claude Code in this folder, and write:**

> Read docs/STARTFROMHERE.md and continue with the next task.

**Is this file up to date?** `git log $(git log -1 --format=%H -- docs/STARTFROMHERE.md)..HEAD` shows the commits after it was last changed. If there are any, somebody forgot `/wrapup`, so read them first.

Last updated 2026-12-22. [README.md](README.md) tells what is in the other documents.

## Where the work stopped

- **Built and used at home:** devices, flows, the Recorder, agents in Chat, voice, graphs, and the doorbell with video and audio. Since 2026-12-19 also a tablet with Android, with MiXion's own certificate, talking with an agent, and MiXion as an app.
- **Built in the last days, and hardly used yet:** the new look, shared values, flows and dashboards that an agent makes, dashboards with scenes, permissions that follow the person who asks, and certificates from Let's Encrypt.
- **Built last:** two looks. The **Workbench v2** is in all apps except the canvas of Flows, with Ctrl+K, an overview in the Explorer, and plugins that are one line each. **Dashboards** have one of their own, for a finger and for reading across a room, with the apps hidden if somebody wants that. See [design/look.md](design/look.md). Both have been tried in browser tests, and not yet used at home. The panels on dashboards, and the slider that turns a lamp on and off, have not been used with real lamps either.
- **Half finished: the refactoring of terms, sessions and calls.** The UI, the documents and the code used different words for the same thing. All terms were agreed on 2026-12-22, and [OVERVIEW.md](OVERVIEW.md) defines them. [REFACTORING.md](REFACTORING.md) is the plan. Steps 0, 1 and 2 are finished: the overview, and all names in the code, the stored data, the tests and the documents. **The user has stopped MiXion, and its real data must be converted before MiXion is started,** see below.
- **The code** is committed on `main`. The full check passed with 1066 tests on 2026-12-22, and so did the browser tests, also with data from the old version that was converted.

## Next tasks, in this order

1. **Carry out step 3 of [REFACTORING.md](REFACTORING.md),** the flow editor, and then the next ones, one step at a time and on `main`. Before step 4, `scripts/flow-models` and `scripts/dashboard-models` measure how well a model works with the new terms. They need a model on the graphics card, so ask the user first.
2. **Use the tablet in the kitchen.** It is let in, has the certificate, and has talked with an agent. MiXion is an app on it. The dashboard has been tried in a pretended kitchen, at the size of the tablet and with touch (`tablet.mjs`). Left is the real one, which the user makes: a group with the lamps and a scene, and a dashboard with the group, the temperature, the humidity and an agent, and maybe a panel with a slider for each lamp, see the [guide](userguides/GUIDE.md). Then maybe a kiosk browser, see [PLAN.md](PLAN.md).

Then choose from [PLAN.md](PLAN.md).

## For the user, once

1. **Convert the stored data,** before MiXion is started again:
   - Make a backup with `bun mixion backup`, and try it with `bun mixion convert --try <the folder of the backup>`. Nothing is changed, and it prints what you must look at yourself.
   - Then run `bun mixion convert`, and start MiXion. The data folder from before is kept beside the new one, as `data-before-<time>`. Remove it when everything works, since it has keys and passwords.
   - Load the page again on each tablet and in each browser. A page from before is refused.
   - **The way back** is the commit `7b7407f` together with the data folder from before.
2. **Approve Pi again** in Administration, if it has not been done since 2026-12-19. It asks for a permission to act for whoever asks. Until then, its agents do not answer.
3. **Turn on the microphone and the speaker** in Settings, in each browser that flows use or that you want to talk with. A flow that speaks in a browser is silent until then. If it is denied, approve the browser again.
4. **Deploy your flows again,** one by one. Those from before 2026-12-19 may do everything. After a deploy, a flow may do what you may do.

The rest of what could be tried is in the [guide](userguides/GUIDE.md) now.

## Questions to be answered

1. What comes after the tablet in the kitchen? A theme editor was mentioned, to choose the yellow of the lamps, see [PLAN.md](PLAN.md).

A reverse proxy and Let's Encrypt wait until they have been explained and there is time, see the [plan](PLAN.md).
