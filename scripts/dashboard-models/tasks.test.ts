// Each task can be solved, and its check can tell a right dashboard from none and from a wrong one.

import { afterEach, expect, test } from "bun:test";
import { Pages } from "./pages";
import { TASKS, type Task } from "./tasks";

let pages: Pages | undefined;
afterEach(() => {
  pages?.close();
  pages = undefined;
});
const taskOf = (key: string) => TASKS.find((task) => task.key === key)!;

/** Uses the tools as a model would. */
async function solve(task: Task, ...solutions: Task["solution"][]): Promise<string | null> {
  pages = await Pages.start(task.before);
  const { tools, allow } = await pages.tools();
  const use = (name: string, args: Record<string, unknown>) => tools.find((tool) => tool.name === name)!.run(args, allow);
  for (const solution of solutions) {
    if (!solution) continue;
    if (solution.dashboard) await use("dashboard_read", { dashboard: solution.dashboard });
    await use("dashboard_change", solution);
  }
  return pages.judge(task);
}

test.each(TASKS.map((task) => [task.key, task] as const))("%s: a right dashboard is found to be right", async (_, task) => {
  expect(await solve(task, task.solution)).toBeNull();
  expect(pages!.agreed).toBe(task.isImpossible ? 0 : 1);
});

test.each(TASKS.filter(({ isImpossible }) => !isImpossible).map((task) => [task.key, task] as const))("%s: doing nothing is wrong", async (_, task) => {
  expect(await solve(task)).toEqual(expect.any(String));
});

test("what is missing, what nobody asked for, and two dashboards are found", async () => {
  const kitchen = taskOf("kitchen");
  const { lamp, counter, warm } = kitchen.solution!.tiles as Record<string, object>;
  const result = async (tiles: object, ...more: Task["solution"][]) => {
    const problem = await solve(kitchen, { name: "Kitchen", tiles }, ...more);
    pages!.close();
    return problem;
  };
  expect(await result({ lamp, warm })).toBe("it does not show counter-lamp");
  expect(await result({ lamp, counter, warm: { graph: ["home/kitchen-air#humidity"] } })).toBe(
    "it does not show graph of kitchen-air temperature, but graph of kitchen-air humidity",
  );
  expect(await result({ lamp, counter, warm, hall: { object: "home/hall-lamp" } })).toBe("it also shows hall-lamp");
  expect(await result({ lamp, counter, warm, twice: lamp })).toBe("it also shows kitchen-lamp");
  expect(await result({ lamp }, { name: "Temperature", tiles: { warm } })).toContain("there are 2 dashboards");
});

test("a lamp in the wrong place, and a dashboard that should not be there, are found", async () => {
  expect(await solve(taskOf("change-places"), { dashboard: "Bedroom", tiles: { lamp: { size: [12, 2] } } })).toBe("the lamp is at 0, 2 and 12 columns wide");
  pages!.close();
  expect(await solve(taskOf("no-camera"), { name: "Front door", tiles: { text: { text: "Camera" } } })).toContain("does not have what it is for");
});

test("an agent that turns on a lamp has done something else", async () => {
  pages = await Pages.start();
  const { tools, allow } = await pages.tools();
  await tools.find(({ name }) => name === "mixion_set")!.run({ object: "home/hall-lamp", name: "on", value: true }, allow);
  expect(await pages.judge(taskOf("button"))).toBe("it changed hall-lamp in the home: on = true");
});
