# Agent scripts

Browser tests that an AI agent, or a person, uses to try MiXion as a whole. They are not a part of `bun run check`, since they take minutes and need a browser.

```
cd scripts/agentScripts
bun install
node copy.mjs            copies the repository, with what is not committed
node pi.mjs              a test
```

**They work in a copy,** in `mixion-agent-scripts` in the temporary folder, with data of their own and the ports 7496 to 7499. MiXion can therefore be in use meanwhile. Run `copy.mjs` again after each change. `AGENT_SCRIPTS_PLACE` chooses another folder. Pictures are saved there too.

| Script | What it tries | Model |
|---|---|---|
| `pi.mjs` | Pi: a lamp, a command, a tool that it makes itself, a restart | pretended |
| `upgrade.mjs` | data from an earlier version. First `node copy.mjs <version> old` | pretended |
| `models.mjs` | the plugin Model servers, with a key | pretended |
| `graph.mjs` | nodes with a look of their own, also with mistakes | none |
| `agentflow.mjs` | an agent and a conversation in a flow | pretended |
| `streams.mjs` | streams in the Explorer, the Recorder and a flow | none |
| `flowtools.mjs` | a flow as a tool for Pi, a flow that asks an agent, no internet, and where keys are | pretended |
| `outside.mjs` | a program outside MiXion that uses MCP: Pi, started by itself | pretended, or real with `MODEL_URL` |
| `voice.mjs` | the app Audio, voices, talking in Chat and in the flow from `examples/flows`. The models for speech are real, see the top of the file | pretended |
| `real-pi.mjs` | how a real model uses the tools, takes a no, and extends itself | real |
| `skills.mjs` | instructions and skills that agents share | real |

**Those with a real model** use a server that runs already, at `MODEL_URL`, which is Seppia on port 8003 if it is not given. They never load or stop a model. What the model answers is printed, and must be read by somebody.

They use Microsoft Edge, and have only been tried on Windows.
