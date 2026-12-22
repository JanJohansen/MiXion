// Measures how well a model makes dashboards (DESIGN 14.16). Each sentence in tasks.ts is given to the
// model through Pi, as in Chat, in a pretended home of its own, and what is on the dashboards is checked.
// The real home, and MiXion itself, are not used.
//
//   bun scripts/dashboard-models --url http://127.0.0.1:8003/v1 [--model <name>] [--only kitchen] [--times 3]
//
// The model provider must run already. If it needs a token, give it in MODEL_TOKEN. What the model said and did is saved in files, see the last line.

import { GO_ON, measureAll } from "../flow-models/measure";
import { Pages } from "./pages";
import { TASKS } from "./tasks";

await measureAll("mixion-dashboard-models", TASKS, async (task, ask) => {
  const pages = await Pages.start(task.before);
  try {
    const { tools, allow } = await pages.tools();
    await ask(task.text, tools, allow);
    if (!task.isImpossible && pages.agreed === 0) await ask(GO_ON, tools, allow);
    return await pages.judge(task);
  } finally {
    pages.close();
  }
});
