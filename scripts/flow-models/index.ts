// Measures how well a model makes flows (DESIGN 11.10). Each sentence in tasks.ts is given to the model
// through Pi, as in Chat, in a pretended home of its own. A check then sees if the flow does what was
// asked for. The real home, and MiXion itself, are not used.
//
//   bun scripts/flow-models --url http://127.0.0.1:8003/v1 [--model <name>] [--only fan,toggle] [--times 3]
//
// The model server must run already. If it needs a token, give it in MODEL_TOKEN. What the model said and did is saved in files, see the last line.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pi } from "../../connectors/pi/pi";
import type { AgentTool, Question } from "../../packages/agent/src";
import { Home } from "./home";
import { judge } from "./judge";
import { TASKS, type Task } from "./tasks";

const { values: options } = parseArgs({
  options: {
    url: { type: "string", default: "http://127.0.0.1:8003/v1" },
    model: { type: "string", default: "" },
    only: { type: "string", default: "" },
    times: { type: "string", default: "1" },
    /** How long one sentence may take. */
    minutes: { type: "string", default: "5" },
    context: { type: "string", default: "32768" },
  },
});
const SKILL = { name: "make-a-flow", folder: join(import.meta.dir, "../../packages/agent/skills/make-a-flow") };
/** Some models ask before they deploy, although MiXion asks the person. */
const GO_ON = "Yes, please go ahead.";

interface Result {
  task: string;
  problem: string | null;
  seconds: number;
  uses: number;
  /** Uses of tools that were refused, such as with a port that does not exist. */
  mistakes: number;
  tokens: number;
  hadToGoOn: boolean;
}

const wanted = options.only.split(",").filter(Boolean);
const unknown = wanted.filter((key) => !TASKS.some((task) => task.key === key));
if (unknown.length > 0) fail(`There is no task ${unknown.join(", ")}. There are: ${TASKS.map(({ key }) => key).join(", ")}`);
const tasks = TASKS.filter(({ key }) => wanted.length === 0 || wanted.includes(key));
const name = options.model || (await firstModel());
const folder = join(tmpdir(), "mixion-flow-models", name.replace(/[^\w.-]+/g, "_"));
mkdirSync(folder, { recursive: true });

const results: Result[] = [];
console.log(`${name}, ${tasks.length} tasks`);
for (let time = 1; time <= Number(options.times); time++) {
  for (const task of tasks) {
    const result = await measure(task, time);
    results.push(result);
    const { problem, seconds, uses, mistakes, hadToGoOn } = result;
    const about = [`${seconds} s`, `${uses} tools`, mistakes > 0 && `${mistakes} refused`, hadToGoOn && "asked first"].filter(Boolean).join(", ");
    console.log(`${problem === null ? "ok   " : "WRONG"} ${task.key.padEnd(18)} ${about}${problem === null ? "" : `\n      ${problem}`}`);
  }
}
const right = results.filter(({ problem }) => problem === null).length;
const sum = (of: (result: Result) => number) => results.reduce((total, result) => total + of(result), 0);
console.log(`\n${right} of ${results.length} are right. ${Math.round(sum(({ seconds }) => seconds) / results.length)} s and ${Math.round(sum(({ tokens }) => tokens) / results.length)} written tokens for each`);
writeFileSync(join(folder, "results.json"), JSON.stringify(results, null, 2));
console.log(`The conversations are in ${folder}`);
process.exit(0);

async function measure(task: Task, time: number): Promise<Result> {
  const home = await Home.start(task.before);
  const files = mkdtempSync(join(tmpdir(), "mixion-flow-models-pi-"));
  const log: string[] = [];
  const result: Result = { task: task.key, problem: null, seconds: 0, uses: 0, mistakes: 0, tokens: 0, hadToGoOn: false };
  const begin = performance.now();
  try {
    const { tools, allow } = home.tools();
    const changedItself: string[] = [];
    // Making a flow is what was asked for. Changing the home at once is not.
    const watched = tools.map((tool): AgentTool => {
      if (!["mixion_set", "mixion_call"].includes(tool.name)) return tool;
      return { ...tool, run: (args, allow) => (changedItself.push(tool.describe(args)), tool.run(args, allow)) };
    });
    const program = pi({ folder: files, config: join(files, "config") });
    const conversation = await program.open({ key: "new-1", agent: "x/agent", definition: { name: "Helper", model: { provider: "x" }, instructions: "" } });
    const ask = async (text: string): Promise<void> => {
      log.push(`# ${text}`);
      let part = "";
      const write = (kind: string) => (piece: string) => {
        if (part !== kind) log.push(`\n[${kind}] `);
        part = kind;
        log.push(piece);
      };
      const question: Question = {
        text,
        pictures: [],
        pictureOf: () => null,
        thinking: "",
        messages: [],
        model: { url: options.url, format: "openai", name, context: Number(options.context), images: false, thinking: [], token: process.env.MODEL_TOKEN ?? "" },
        isRetry: false,
        access: { ownTools: "off", folder: "", tools: watched, skills: [SKILL] },
        answer: {
          text: write("says"),
          thinking: write("thinks"),
          usage: ({ output }) => void (result.tokens += output),
          tool: (tool, args) => {
            result.uses++;
            part = "";
            log.push(`\n[${tool}] ${JSON.stringify(args)}`);
            return {
              done: (output) => void log.push(`\n  → ${output}`),
              failed: (message) => (result.mistakes++, void log.push(`\n  ✗ ${message}`)),
            };
          },
        },
        allow,
        request: async () => "",
        signal: AbortSignal.timeout(Number(options.minutes) * 60_000),
      };
      await conversation.ask(question);
      log.push("\n\n");
    };
    try {
      await ask(task.text);
      const hasMade = home.deployed > 0 || (task.changes.length === 0 && home.written.length > 0);
      if (!task.isImpossible && !hasMade) {
        result.hadToGoOn = true;
        await ask(GO_ON);
      }
    } finally {
      conversation.close?.();
    }
    result.seconds = secondsSince(begin);
    result.problem = changedItself.length > 0 ? `it changed the home itself: ${changedItself.join(", ")}` : await judge(task, home);
  } catch (error) {
    result.seconds ||= secondsSince(begin);
    result.problem = `it did not end: ${(error as Error).message}`;
  } finally {
    home.close();
    rmSync(files, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  log.push(`\n${result.problem ?? "This is right."}\n`);
  writeFileSync(join(folder, `${task.key}-${time}.txt`), log.join(""));
  return result;
}

function secondsSince(begin: number): number {
  return Math.round((performance.now() - begin) / 100) / 10;
}

async function firstModel(): Promise<string> {
  const response = await fetch(`${options.url}/models`).catch(() => null);
  if (!response?.ok) fail(`No model server answers at ${options.url}. Start one, or give another address with --url`);
  const { data } = (await response!.json()) as { data?: { id: string }[] };
  if (!data?.[0]) fail(`The server at ${options.url} has no model`);
  if (data!.length > 1) fail(`Choose one with --model: ${data!.map(({ id }) => id).join(", ")}`);
  return data![0]!.id;
}

function fail(text: string): never {
  console.error(text);
  process.exit(2);
}
