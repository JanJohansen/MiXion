// Decides if what a model has made does what was asked for.

import type { Home } from "./home";
import type { Task } from "./tasks";

/** Null if it is right, or else what is wrong. */
export async function judge(task: Task, home: Home): Promise<string | null> {
  const isOurs = ({ name }: { name: string }) => name === task.before?.name;
  const flows = await home.flows();
  const drafts = flows.filter((flow) => !isOurs(flow) && flow.status === "stopped");
  if (drafts.length > 0 && drafts.length === flows.length) return "it made a draft, but did not deploy it";
  try {
    await home.beginCheck();
    for (const { name, status, errors } of await home.flows()) {
      if (status === "error") return `${name} has errors: ${JSON.stringify(errors)}`;
    }
    await task.check(home);
  } catch (error) {
    return (error as Error).message;
  }
  for (const [key, change] of home.changed) if (!task.changes.includes(key)) return `it also changed ${key}: ${change}`;
  return null;
}
