# MiXion

Read these before changing anything:

- [docs/DESIGN.md](docs/DESIGN.md): what MiXion is and how it works. Section 3 has the vocabulary.
- [docs/PLAN.md](docs/PLAN.md): the build order, and what must be true before each step is done.
- [docs/STARTFROMHERE.md](docs/STARTFROMHERE.md): where the work stopped, and what is next. Bring it up to date
  when a day's work ends.

The code follows the design. If something in the design is wrong, unclear or missing, say so and
agree on a change to the document first. Do not quietly build something else.

## Commands

- `bun install`
- `bun run check`: everything below; run it before saying that work is done
- `bun test`: tests only, one file at a time. `bun run check:tests` runs the files side by side, and
  `bun test --changed` only those that use something that is not committed
- `bun run check:types`: TypeScript
- `bun run check:vue`: TypeScript in Vue components
- `bun run check:boundaries`: which folders may depend on which
- `bun mixion start`: the hub, the Host and all plugins; open http://localhost:7400
- `bun run dev`: the same, and new commits are used while it runs. With `--every-save`, each saved file is
  used at once
- `bun mixion start --setup`: also gives a new setup code, if the administrator's browser is lost
- `bun mixion plugin new <name>`: a new plugin from the template, in `plugins/`
- `bun mixion plugin add <git url>`: a plugin from another repository, also in `plugins/`
- `bun mixion plugin approve <name>`: lets a plugin have the permissions in its package.json, as in Administration
- `bun mixion backup [folder]` and `bun mixion restore <folder>`: everything that is stored
- `bun run demo`: the demo in `examples/demo`
- `bun scripts/load-test.ts`: the load test of the plan, with a hub of its own on port 7499
- `node scripts/agentScripts/<name>.mjs`: browser tests in a copy of the repository, see its README
- `bun examples/new-type.ts`, `bun examples/lamp.ts <name>`, `bun examples/motion.ts <name>`,
  `bun examples/buttons.ts <name>` and `bun examples/streams.ts`: objects to look at in the Explorer, or to use in a flow
- `examples/flows/`: flows to import in Flows, such as one that talks with an agent

## Main rules

- `packages/` never depends on `apps/`, `operators/` or `connectors/`.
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
