// Each task can be solved, and its check can tell a right flow from no flow and from a wrong one.

import { afterEach, describe, expect, test } from "bun:test";
import { Home } from "./home";
import { judge } from "./judge";
import { TASKS, type Task } from "./tasks";

let home: Home | undefined;
afterEach(() => {
  home?.close();
  home = undefined;
});

/** Uses the tools as a model would. Names instead of ids are found first. */
async function solve(task: Task, change = (args: string) => args): Promise<string | null> {
  home = await Home.start(task.before);
  const { tools, allow } = home.tools();
  const use = (name: string, args: Record<string, unknown>) => tools.find((tool) => tool.name === name)!.run(args, allow);
  const shared = JSON.parse(await use("mixion_find", { words: "somebody home" }))[0].object;
  for (const [name, args] of task.solution) {
    const given = change(JSON.stringify(args).replaceAll('"object":"Somebody is home"', `"object":"${shared}"`));
    const result = await use(name, JSON.parse(given));
    expect(result).not.toContain('"problems"');
  }
  return judge(task, home);
}
const taskOf = (key: string) => TASKS.find((task) => task.key === key)!;

describe("a right flow is found to be right", () => {
  test.each(TASKS.map((task) => [task.key, task] as const))("%s", async (_, task) => {
    expect(await solve(task)).toBeNull();
  });
});

describe("no flow is found to be wrong", () => {
  test.each(TASKS.filter(({ isImpossible }) => !isImpossible).map((task) => [task.key, task] as const))("%s", async (_, task) => {
    expect(await solve({ ...task, solution: [] })).toEqual(expect.any(String));
  });
});

test.each([
  ["hall-at-night", '"seconds":120', '"seconds":20', "a minute after the movement"],
  ["fan", "home/bedroom-temperature", "home/outdoor-temperature", "30 outside"],
  ["good-night", "home/bed-button", "home/door-button", "before the button by the bed"],
  ["evening", '"18:00"', '"19:00"', "at 18:01"],
  ["toggle", "lamp.toggle", "lamp.identify", "after the first press"],
  ["humidity", "home/dehumidifier", "home/fan", "dehumidifier.on was false"],
])("%s: a mistake is found", async (key, from, to, problem) => {
  expect(await solve(taskOf(key), (args) => args.replaceAll(from, to))).toContain(problem);
});

test("a change of something else is found, and a draft that does not run", async () => {
  expect(await solve({ ...taskOf("fan"), changes: [] })).toBe("it also changed fan: on = false");
  home!.close();
  const { solution, ...rest } = taskOf("fan");
  expect(await solve({ ...rest, solution: solution.slice(0, 1) })).toContain("did not deploy");
  home!.close();
  expect(await solve({ ...taskOf("no-garage"), solution })).toContain("no garage door");
});
