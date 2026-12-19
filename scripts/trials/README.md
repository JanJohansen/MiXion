# Trials

Small scripts that showed how to connect Pi, GitHub Copilot and Claude before anything was built (docs/archive/AI.md, section 2). They are examples to copy from in step 9A, and are deleted when its plugins exist. They are not a workspace, and not a part of `bun run check`.

```
cd scripts/trials
bun install                              about 700 MB
mkdir home work
WAIT=5 bun pi.ts                         needs Seppia on port 8003
RESUME=1 bun pi.ts                       continues the conversation
WAIT=5 bun copilot.ts
WAIT=5 bun claude.ts                     only with the fake model
MODEL_FILE=... node seppia-browser.mjs   the plugin for Seppia, on port 7497 to 7499
```

- `mcp.ts` is our tool as an MCP server. `WAIT` is how many seconds it waits, like a person who must approve.
- `fake.ts` is a model server for tests, in both formats. With `bun fake.ts` running, use it with `MODEL_URL=http://127.0.0.1:7496/v1`.
- No login is used: each script has its own `home`.
- A correct answer ends with the code word from the skill, which shows that the skill was read.
