// Measures how well a model makes flows (DESIGN 11.10). Each sentence in tasks.ts is given to the model
// through Pi, as in Chat, in a pretended home of its own. A check then sees if the flow does what was
// asked for. The real home, and MiXion itself, are not used.
//
//   bun scripts/flow-models --url http://127.0.0.1:8003/v1 [--model <name>] [--only fan,toggle] [--times 3]
//
// The model provider must run already. If it needs a token, give it in MODEL_TOKEN. What the model said and did is saved in files, see the last line.

import type { AgentTool } from "../../packages/agent/src";
import { Home } from "./home";
import { judge } from "./judge";
import { GO_ON, measureAll } from "./measure";
import { TASKS } from "./tasks";

await measureAll("mixion-flow-models", TASKS, async (task, ask) => {
  const home = await Home.start(task.before);
  try {
    const { tools, allow } = home.tools();
    const changedItself: string[] = [];
    // Making a flow is what was asked for. Changing the home at once is not.
    const watched = tools.map((tool): AgentTool => {
      if (!["mixion_set", "mixion_call"].includes(tool.name)) return tool;
      return { ...tool, run: (args, allow) => (changedItself.push(tool.describe(args)), tool.run(args, allow)) };
    });
    await ask(task.text, watched, allow);
    const hasMade = home.deployed > 0 || (task.changes.length === 0 && home.written.length > 0);
    if (!task.isImpossible && !hasMade) await ask(GO_ON, watched, allow);
    return changedItself.length > 0 ? `it changed the home itself: ${changedItself.join(", ")}` : await judge(task, home);
  } finally {
    home.close();
  }
});
