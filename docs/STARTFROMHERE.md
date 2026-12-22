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
- **Half finished: the refactoring of terms, sessions and calls.** The UI, the documents and the code used different words for the same thing. All terms were agreed on 2026-12-22, and [OVERVIEW.md](OVERVIEW.md) defines them. [REFACTORING.md](REFACTORING.md) is the plan. Steps 0 to 4 are finished: the overview, all names in the code, the stored data, the tests and the documents, the descriptions of all types, ports and objects, and the flow editor, where ports and links have shapes and colours, a refused link tells what to do instead, and the values that are received are limited ([DESIGN 11.11](design/flows.md)). The real data of the user has been converted, and MiXion has been started with it. A model makes flows and dashboards as well as before, also after step 4, see [MEASUREMENTS.md](MEASUREMENTS.md).
- **The code** is committed on `main`. The full check passed with 1096 tests on 2026-12-22 after step 4, and so did all browser tests, also `real-pi` and `skills` with a real model. The new look of the flow editor has not been used at home yet.

## Next tasks, in this order

1. **Carry out step 5 of [REFACTORING.md](REFACTORING.md),** agents, sessions and harnesses, and then the next ones, one step at a time and on `main`. Its design is proposed in [design/sessions-proposal.md](design/sessions-proposal.md), and must be agreed on before anything is built. After it, `scripts/flow-models` and `scripts/dashboard-models` measure again how well a model works. They need a model on the graphics card, so ask the user first.
2. **Use the tablet in the kitchen.** It is let in, has the certificate, and has talked with an agent. MiXion is an app on it. The dashboard has been tried in a pretended kitchen, at the size of the tablet and with touch (`tablet.mjs`). Left is the real one, which the user makes: a group with the lamps and a scene, and a dashboard with the group, the temperature, the humidity and an agent, and maybe a panel with a slider for each lamp, see the [guide](userguides/GUIDE.md). Then maybe a kiosk browser, see [PLAN.md](PLAN.md).

Then choose from [PLAN.md](PLAN.md).

## For the user, once

1. **After the conversion of the stored data:**
   - Load the page again on each tablet and in each browser. A page from before is refused.
   - Remove `backups/2026-12-22-before-convert-files` when everything works, since it has keys and passwords. It has the three files from before the conversion. **The way back** is the commit `7b7407f` together with these files.
   - Remove `backups/2026-12-22-074808.unfinished` too. It is the backup that was stopped.
2. **Approve Pi again** in Administration, if it has not been done since 2026-12-19. It asks for a permission to act for whoever asks. Until then, its agents do not answer.
3. **Turn on the microphone and the speaker** in Settings, in each browser that flows use or that you want to talk with. A flow that speaks in a browser is silent until then. If it is denied, approve the browser again.
4. **Deploy your flows again,** one by one. Those from before 2026-12-19 may do everything. After a deploy, a flow may do what you may do.

The rest of what could be tried is in the [guide](userguides/GUIDE.md) now.

## Questions to be answered

1. The six questions at the end of [design/sessions-proposal.md](design/sessions-proposal.md).
2. Should a person be able to write a description where the name of an object is changed, such as for a flow or an agent? The owner of an object can set one, but the UI has no field for it, see [PLAN.md](PLAN.md).
3. What comes after the tablet in the kitchen? A theme editor was mentioned, to choose the yellow of the lamps, see [PLAN.md](PLAN.md).
4. When should we discuss how values are transported, before or after step 5? The user may have an idea for subscriptions, see [PLAN.md](PLAN.md). It begins with a section of the design that is missing.
5. Should `flow_draft` tell an agent which nodes have no links? Suggested: yes, since a flow without them does nothing and has no errors, see Agents in [PLAN.md](PLAN.md).

A reverse proxy and Let's Encrypt wait until they have been explained and there is time, see the [plan](PLAN.md).
