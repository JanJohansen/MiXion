# Start from here

**When something is finished, write `/wrapup` in Claude Code, or ask for it.** It cleans up, compares this file with what was done and corrects it, runs the full check, commits, and pushes `main` to GitHub. Then it shows what it has checked. The steps are in [wrapup](../.claude/skills/wrapup/SKILL.md), which other agents can follow too. A new session must be able to go on from this file alone.

**To continue, write `/clear` or open Claude Code in this folder, and write:**

> Read docs/STARTFROMHERE.md and continue with the next task.

**Is this file up to date?** `git log $(git log -1 --format=%H -- docs/STARTFROMHERE.md)..HEAD` shows the commits after it was last changed. If there are any, somebody forgot `/wrapup`, so read them first.

Last updated 2026-12-22. [README.md](README.md) tells what is in the other documents.

## Where the work stopped

- **Built and used at home:** devices, flows, the Recorder, agents in Chat, voice, graphs, and the doorbell with video and audio. Since 2026-12-19 also a tablet with Android, with MiXion's own certificate, talking with an agent, and MiXion as an app.
- **Built in the last days, and hardly used yet:** the new look, shared values, flows and dashboards that an agent makes, dashboards with scenes, permissions that follow the person who asks, and certificates from Let's Encrypt.
- **Built last:** two looks. The **Workbench v2** is in all apps except the canvas of Flows, with Ctrl+K, an overview in the Explorer, and plugins that are one line each. **Dashboards** have one of their own, for a finger and for reading across a room, with the apps hidden if somebody wants that. See [design/look.md](design/look.md). Both have been tried in browser tests, and not yet used at home. The panels on dashboards, and the slider that turns a lamp on and off, have not been used with real lamps either.
- **Half finished: the refactoring of terms, sessions and calls.** All terms were agreed on 2026-12-22, and [OVERVIEW.md](OVERVIEW.md) defines them. [REFACTORING.md](REFACTORING.md) is the plan. Steps 0 to 6 are finished: the names everywhere, the stored data, the flow editor, the descriptions, sessions and harnesses, and call outputs. The real data of the user was converted after step 2 and again after step 5. MiXion ran with it afterwards on the same day, but whether everything works is for the user to say. Step 7 is left: functions, scripts and property editors.
- **Call outputs** (step 6) are the newest part. A node can call another one and get its result, through a link with a double line. The node Tool uses this to answer an agent, scripts can use it too, and `ask` of AskAgent returns the answer. It has been tried in tests and in a browser with a pretended model, and not yet at home or with a real model.
- **The code** is committed on `main`. On 2026-12-22, the full check passed with 1167 tests, and all browser tests have passed since step 6, except the two that need a real model. Flows and dashboards were measured with a real model after step 5, and it works as well as before, see [MEASUREMENTS.md](MEASUREMENTS.md). Two problems that were found on the way have been corrected: a session with Pi can now go on when it has become larger than the context (DESIGN 14.9), and a script that forgets `.value` gets an error (DESIGN 11.4). Neither has been tried with a real model. The user has not said yet how the new look of the flow editor, and sessions as they are since step 5, work at home.

## Next tasks, in this order

1. **Use the tablet in the kitchen.** It is let in, has the certificate, and has talked with an agent. MiXion is an app on it. The dashboard has been tried in a pretended kitchen, at the size of the tablet and with touch (`tablet.mjs`). Left is the real one, which the user makes: a group with the lamps and a scene, and a dashboard with the group, the temperature, the humidity and an agent, and maybe a panel with a slider for each lamp, see the [guide](userguides/GUIDE.md). Then maybe a kiosk browser, see [PLAN.md](PLAN.md).

Then discuss how values are transported, which was agreed to come after step 6. The user may have an idea for subscriptions, see [PLAN.md](PLAN.md). It begins with a section of the design that is missing. After that comes step 7 in [REFACTORING.md](REFACTORING.md), functions, scripts and property editors, which begins with a design to agree on. Or choose from [PLAN.md](PLAN.md).

## For the user, once

1. **See that everything works after the conversion for step 5,** which was done on 2026-12-22. Agents, voices, flows, dashboards and approvals were kept, and the old sessions were left out.
   - Start MiXion with `bun mixion start`, and load the page again on each tablet and in each browser.
   - Flows that were exported to files before must be converted too, with `bun mixion convert <file>`.
   - Remove `backups/2026-12-22-before-step-5-files` when everything works, since it has keys and passwords. It has the three files from before this conversion. **The way back** is the commit `72d5a0f` together with these files.
   - `plugins/pi/conversations` and `plugins/basic/pictures` in the data folder have what is left of the old sessions. They can be removed.
2. **Update flows with the node Tool,** if you have any. The node shows an error since step 6. Choose the node, update it to version 2, remove the link to `answer`, and link `run` to what gives the answer, such as `send` of Text. Then deploy the flow. Without such a node, there is nothing to do.
3. **Clean up after the first conversion:**
   - Remove `backups/2026-12-22-before-convert-files` when everything works, since it has keys and passwords. It has the three files from before the conversion. **The way back** is the commit `7b7407f` together with these files.
   - Remove `backups/2026-12-22-074808.unfinished` too. It is the backup that was stopped.
4. **Approve Pi again** in Administration, if it has not been done since 2026-12-19. It asks for a permission to act for whoever asks. Until then, its agents do not answer.
5. **Turn on the microphone and the speaker** in Settings, in each browser that flows use or that you want to talk with. A flow that speaks in a browser is silent until then. If it is denied, approve the browser again.
6. **Deploy your flows again,** one by one. Those from before 2026-12-19 may do everything. After a deploy, a flow may do what you may do.

The rest of what could be tried is in the [guide](userguides/GUIDE.md) now.

## Questions to be answered

1. Should a person be able to write a description where the name of an object is changed, such as for a flow or an agent? The owner of an object can set one, but the UI has no field for it, see [PLAN.md](PLAN.md).
2. What comes after the tablet in the kitchen? A theme editor was mentioned, to choose the yellow of the lamps, see [PLAN.md](PLAN.md).
3. Should `flow_draft` tell an agent which nodes have no links? Suggested: yes, since a flow without them does nothing and has no errors. This is small, see Agents in [PLAN.md](PLAN.md).
4. Should `bun mixion convert` only copy the files that it changes, instead of making a backup of the whole data folder? Suggested: yes. The audio models can be downloaded again, and the backup of 2026-12-22 was stopped since it took too long. DESIGN 13.7 must then be changed.

A reverse proxy and Let's Encrypt wait until they have been explained and there is time, see the [plan](PLAN.md).
