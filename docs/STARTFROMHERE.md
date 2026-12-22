# Start from here

**When something is finished, write `/wrapup` in Claude Code, or ask for it.** It cleans up, compares this file with what was done and corrects it, runs the full check, commits, and pushes `main` to GitHub. Then it shows what it has checked. The steps are in [wrapup](../.claude/skills/wrapup/SKILL.md), which other agents can follow too. A new session must be able to go on from this file and the plan alone.

**To continue, write `/clear` or open Claude Code in this folder, and write:**

> Read docs/STARTFROMHERE.md, and let me choose what is next.

**Is this file up to date?** `git log $(git log -1 --format=%H -- docs/STARTFROMHERE.md)..HEAD` shows the commits after it was last changed. If there are any, somebody forgot `/wrapup`, so read them first.

Last updated 2026-12-22. [README.md](README.md) tells what is in the other documents.

## What is next

**The user chooses, and nothing has been begun.** Read ["Choose what is next"](PLAN.md#choose-what-is-next) in the plan, show the user its rows with their numbers, and ask which one to begin with. Do not begin with any of them before that. When one has been chosen, read what the plan and the design say about it. If it needs a design, agree on the design before anything is built.

The plan also has [what the user does](PLAN.md#what-the-user-does), and the [questions to be answered](PLAN.md#questions-to-be-answered).

## Where the work stopped

- **Built and used at home:** devices, flows, the Recorder, agents in Chat, voice, graphs, and the doorbell with video and audio. Since 2026-12-19 also a tablet with Android, with MiXion's own certificate, talking with an agent, and MiXion as an app.
- **Built since then, and hardly used at home yet:** shared values, flows and dashboards that an agent makes, dashboards with scenes and panels, permissions that follow the person who asks, certificates from Let's Encrypt, and the new look of the apps, of dashboards and of the flow editor ([design/look.md](design/look.md)).
- **The refactoring of terms, sessions and calls:** steps 0 to 6 in [REFACTORING.md](REFACTORING.md) are finished, and step 7 has not been begun. [OVERVIEW.md](OVERVIEW.md) defines the terms. The real data of the user was converted after step 2 and again after step 5, and step 6 needs no conversion. MiXion ran with the data afterwards, but whether everything works is for the user to say.
- **Built last: call outputs** (step 6). A node can call another one and get its result, through a link with a double line. The node Tool uses this to answer an agent, scripts can use it too, and `ask` of AskAgent returns the answer. Call outputs have been tried in tests, and in a browser with a pretended model.
- **The code** is committed on `main`, and nothing is half finished in it. On 2026-12-22, the full check passed with 1167 tests. All browser tests passed too, except `real-pi` and `skills`, which need a real model and were not run. The part `voices` of `voice` did nothing, since it needs a recording of a voice. Flows and dashboards were last measured with a real model after step 5, before call outputs, see [MEASUREMENTS.md](MEASUREMENTS.md).
