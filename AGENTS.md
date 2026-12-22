# MiXion

Read these before changing anything:

- [docs/STARTFROMHERE.md](docs/STARTFROMHERE.md): where the work stopped, and how to go on. Keep it at one page, and
  bring it up to date when something is finished, as [wrapup](.claude/skills/wrapup/SKILL.md) tells.
- [docs/OVERVIEW.md](docs/OVERVIEW.md): how the parts of MiXion fit together, and the vocabulary. Use its terms, and no
  others, in the code, the UI and the documents.
- [docs/DESIGN.md](docs/DESIGN.md): what MiXion is, and which file in `docs/design/` has which section.
  Then read the sections about what is to be changed, and those that they refer to. Not all of them.
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): where things are, and what has cost time before.

[docs/README.md](docs/README.md) tells what is in the other documents, and where something new goes. Each thing is told
in one place. Sections of the design keep their numbers, since the code refers to them as "DESIGN 12.6". Correct
[docs/userguides/](docs/userguides/) when something that they tell about changes.

The code follows the design. If something in the design is wrong, unclear or missing, say so and
agree on a change to the document first. Do not quietly build something else.

## Commands

- `bun install`
- `bun run check`: everything below, in about 11 seconds
- `bun run check --changed`: only what can be affected by what is not committed, and it tells what it left
  out. With `--changed=<commit>`, everything after that commit
- `bun test <folder>`: the tests of one folder. `bun run check:tests` runs all files side by side. Do not use
  `bun test --changed`, since it does not follow imports between packages
- `bun run check:types`: TypeScript
- `bun run check:vue`: TypeScript in Vue components
- `bun run check:boundaries`: which folders may depend on which
- `bun run check:terms`: finds terms that MiXion no longer uses. If one is right where it is, add an exception with the
  reason in `scripts/check-terms.ts`
- `bun mixion start`: the hub, the Host and all plugins; open http://localhost:7400
- `bun run dev`: the same, and new commits are used while it runs. With `--every-save`, each saved file is
  used at once
- `bun mixion start --setup`: also gives a new setup code, if the administrator's browser is lost
- `bun mixion plugin new <name>`: a new plugin from the template, in `plugins/`
- `bun mixion plugin add <git url>`: a plugin from another repository, also in `plugins/`
- `bun mixion plugin approve <name>`: lets a plugin have the permissions in its package.json, as in Administration
- `bun mixion certificate`: lets tablets and phones at home use MiXion, with a file to install on each, as System in
  Administration does
- `bun mixion certificate --letsencrypt <name>`: the same with a domain name, without a file. Only the user can run it,
  since it needs their name and router, and accepts terms
- `bun mixion backup [folder]` and `bun mixion restore <folder>`: everything that is stored
- `bun mixion convert`: gives data from an earlier version the names of this one, after a backup. With `--try <backup>` it only
  tells what it would do, and with a file it converts an exported flow (DESIGN 13.7)
- `bun run demo`: the demo in `examples/demo`
- `bun scripts/load-test.ts`: many clients, streams and views, with a hub of its own on port 7499
- `bun scripts/flow-models --url http://127.0.0.1:8003/v1`: how well a model makes flows, in a pretended home. The
  model provider must run already, so ask before using one
- `bun scripts/dashboard-models --url http://127.0.0.1:8003/v1`: the same for dashboards, with six of them
- `node scripts/agentScripts/run.mjs <names>`: browser tests in a copy of the repository, one after the other and on
  few threads, see its README
- `bun examples/new-type.ts`, `bun examples/lamp.ts <name>`, `bun examples/motion.ts <name>`,
  `bun examples/buttons.ts <name>` and `bun examples/streams.ts`: objects to look at in the Explorer, or to use in a flow
- `examples/flows/`: flows to import in Flows, such as one that talks with an agent

## What to run when

- **While working:** `bun run check --changed`. A change in an app takes about 5 seconds, and one in `core`
  runs nearly everything.
- **Before each commit on `main`:** `bun run check`. `bun run dev` uses each commit in a real house at once.
- **Browser tests:** those for the folders that were changed, see the table in
  [scripts/agentScripts/README.md](scripts/agentScripts/README.md), and all of them when a step of the plan
  is finished.
- A test that reads files in another folder, which its package.json does not tell about, must be added to
  `ALSO_READ` in `scripts/affected.ts`.

## Main rules

- `packages/` never depends on `apps/`, `node-types/` or `connectors/`.
- `packages/core` does no I/O and runs in browsers, Bun and Node. It has no runtime dependencies.
- The hub knows nothing about flows, lamps or Plex. Connectors and apps are ordinary clients.
- The value types and matching rules in DESIGN 5 are fixed for version 1.
- Behaviour that clients in other languages must share is tested with JSON cases in
  `packages/protocol-tests`.
- What an AI agent may do is checked by our code, and never left to the model or its instructions.
- Permissions belong to identities. Never ask "is this the administrator?", ask for a permission.
- The hub must not be reachable from other machines before step 5 of the plan is done.
- `plugins/` holds other repositories. It is ignored by Git and is not a workspace.
- Write `MiXion` in text and `mixion` in code.
