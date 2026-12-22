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
- **Half finished: the refactoring of terms, sessions and calls.** All terms were agreed on 2026-12-22, and [OVERVIEW.md](OVERVIEW.md) defines them. [REFACTORING.md](REFACTORING.md) is the plan. Steps 0 to 5 are finished: the names everywhere, the stored data, the flow editor, the descriptions, and sessions and harnesses. The real data of the user has the names from step 2, and **must be converted once more before MiXion is started,** see below. The hub refuses to start until then. Steps 6 and 7 are left.
- **The code** is committed on `main`. On 2026-12-22, after step 5, the full check passed with 1123 tests, and so did all browser tests except `real-pi` and `skills`, which need a real model. They passed after step 4, and so did the measurements of flows and dashboards, see [MEASUREMENTS.md](MEASUREMENTS.md). The new look of the flow editor, and sessions as they are since step 5, have not been used at home yet.

## Next tasks, in this order

1. **Measure with a real model after step 5,** with `scripts/flow-models` and `scripts/dashboard-models`, and run the browser tests `real-pi` and `skills`. They need a model on the graphics card, so ask the user first. Everything else in step 5 is finished.
2. **Use the tablet in the kitchen.** It is let in, has the certificate, and has talked with an agent. MiXion is an app on it. The dashboard has been tried in a pretended kitchen, at the size of the tablet and with touch (`tablet.mjs`). Left is the real one, which the user makes: a group with the lamps and a scene, and a dashboard with the group, the temperature, the humidity and an agent, and maybe a panel with a slider for each lamp, see the [guide](userguides/GUIDE.md). Then maybe a kiosk browser, see [PLAN.md](PLAN.md).

Then choose from [PLAN.md](PLAN.md).

## For the user, once

1. **Convert the stored data before MiXion is started.** Agents, voices, flows, dashboards and approvals are kept, and the old sessions are left out.
   - **An agent can do it, when you say so,** in the same way as on 2026-12-22. `bun mixion convert` on the whole folder first makes a backup of everything in it, also the audio models and the Python of OmniVoice, which are many GB.
   - MiXion must be stopped. `hub.sqlite`, `plugins.json` and `plugins/recorder/history.sqlite`, with the files that end with `-wal` and `-shm`, are copied to two folders in `backups/`. One is kept, `bun mixion convert --data <the other>` converts the other, and the result is copied back when it has been checked.
   - Run `bun mixion start`, and load the page again on each tablet and in each browser.
   - Flows that were exported to files before must be converted too, with `bun mixion convert <file>`.
   - `plugins/pi/conversations`, `plugins/pi/pictures` and `plugins/basic/pictures` in the data folder have what is left of the old sessions. They can be removed.
2. **Clean up after the first conversion:**
   - Remove `backups/2026-12-22-before-convert-files` when everything works, since it has keys and passwords. It has the three files from before the conversion. **The way back** is the commit `7b7407f` together with these files.
   - Remove `backups/2026-12-22-074808.unfinished` too. It is the backup that was stopped.
3. **Approve Pi again** in Administration, if it has not been done since 2026-12-19. It asks for a permission to act for whoever asks. Until then, its agents do not answer.
4. **Turn on the microphone and the speaker** in Settings, in each browser that flows use or that you want to talk with. A flow that speaks in a browser is silent until then. If it is denied, approve the browser again.
5. **Deploy your flows again,** one by one. Those from before 2026-12-19 may do everything. After a deploy, a flow may do what you may do.

The rest of what could be tried is in the [guide](userguides/GUIDE.md) now.

## Questions to be answered

1. Should a person be able to write a description where the name of an object is changed, such as for a flow or an agent? The owner of an object can set one, but the UI has no field for it, see [PLAN.md](PLAN.md).
2. What comes after the tablet in the kitchen? A theme editor was mentioned, to choose the yellow of the lamps, see [PLAN.md](PLAN.md).
3. When should we discuss how values are transported, before or after step 6? The user may have an idea for subscriptions, see [PLAN.md](PLAN.md). It begins with a section of the design that is missing.
4. Should `flow_draft` tell an agent which nodes have no links? Suggested: yes, since a flow without them does nothing and has no errors. This is small, see Agents in [PLAN.md](PLAN.md).

5. Should `bun mixion convert` only copy the files that it changes, instead of making a backup of the whole data folder? Suggested: yes. The audio models can be downloaded again, and the backup of 2026-12-22 was stopped since it took too long. DESIGN 13.7 must then be changed.

A reverse proxy and Let's Encrypt wait until they have been explained and there is time, see the [plan](PLAN.md).
