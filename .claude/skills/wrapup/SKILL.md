---
name: wrapup
description: Ends a piece of work in MiXion - cleans up, brings the start page up to date and shows that it is, commits and pushes, so that a new session can go on from docs/STARTFROMHERE.md alone.
---

# Wrap up

The user typed `/wrapup`. That is permission to commit what is finished and to push `main` this one time. It is not permission to force a push, to touch `data/`, or to stop the MiXion that is in use (ports 7400 and 7420).

Do not trust what you remember from the session. Look at each thing, and report what you found.

## 1. Clean up

- Stop background tasks that you started, by their id. Nothing from tests may listen on ports 7494 to 7499.
- Remove what your tests left behind: `data-*` in the folder of the browser tests, port forwards for a tablet, and your own files in the scratchpad.
- Look at `git status`, `git stash list` and `git worktree list`.
- **Unfinished work is not committed as if it were finished.** `bun run dev` uses each commit in a real house. Tell what it is in the start page, and ask the user if it is not clear what should happen with it.

## 2. Bring the documents up to date

List the commits since the start page was last changed, and read what they did:

```
git log --stat $(git log -1 --format=%H -- docs/STARTFROMHERE.md)..HEAD
```

For each of them, and for what was said in this session, see that it is told in the right place, as `docs/README.md` says:

- **`docs/STARTFROMHERE.md`:** where the work stopped, and how to go on: either the user chooses from the plan, or what the user has chosen already. Read every sentence that is there, and correct or remove what is no longer true. At most one page, about 45 lines. Change the date.
- **`docs/PLAN.md`:** all next steps, what the user must do, and open questions. What is done or has been tried is removed, and what is left is added. "Choose what is next" has the steps that can be begun now.
- **`docs/DECISIONS.md`:** what the user has decided.
- **`docs/design/` and `docs/userguides/`:** what works in another way than they tell.
- **`docs/DEVELOPMENT.md`:** what cost time, and can do so again.

Keep agreements about how to work with the user in your memory, if you have one, and not in the repository.

## 3. Check the start page as a stranger

Read it again as somebody who knows nothing about this session. Then check against the repository, and not from memory:

- each file that it links to is there;
- each next task is not already done: search the code and the commits for it;
- what it says about tests, commits and what is running is what you have just seen;
- what only the user can know, such as whether something works on their tablet, is either something they have said, or is marked as not tried.

## 4. Check, commit and push

1. Run `bun run check`, and save all that it prints. If it fails, find out why. Do not push, and do not try again until it passes by luck.
2. The repository is public. Search what is not pushed (`git diff origin/main..main`, the messages and the authors) for the user's email address, names and addresses of their devices, keys and tokens. If there is something, stop and tell.
3. Commit, and push `main`. If the push is refused, tell why, and do not force it.
4. See that it arrived: after `git fetch`, `git status -sb` shows no difference from `origin/main`, and nothing is left to commit.

## 5. Report

Short, with a table, so that the user can see that it is up to date and need not take your word for it:

| Checked | Found |
|---|---|
| The start page | how many commits it was compared with, and what was corrected in it |
| Full check | passed or not, with the number of tests |
| Saved and pushed | the last commit, and that GitHub has the same one |
| Left running or lying around | nothing, or what |
| Could not be checked | such as what only the user can see |

Then what is next in one sentence, and: "Write `/clear`, and then: " followed by the line that the start page says to write.
