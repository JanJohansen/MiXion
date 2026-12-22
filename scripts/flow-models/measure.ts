// Gives a model one task after the other through Pi, as in Chat, and tells how many it did right. What
// a task is, and how to see if it is right, is decided by those who use this.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pi } from "../../connectors/pi/pi";
import { type AgentTool, type Allow, contextOf, newId, type SessionEntry, type Turn } from "../../packages/agent/src";

/** An agent that may make flows has it in Chat too. */
const SKILL = { name: "make-a-flow", folder: join(import.meta.dir, "../../packages/agent/skills/make-a-flow") };
/** Some models ask before they do it, although MiXion asks the person. */
export const GO_ON = "Yes, please go ahead.";

interface Result {
  task: string;
  problem: string | null;
  seconds: number;
  toolCalls: number;
  /** Tool calls that were refused, such as with a port that does not exist. */
  mistakes: number;
  tokens: number;
  hadToGoOn: boolean;
}
/** Says something to the model, and waits until it has answered. */
export type Ask = (text: string, tools: AgentTool[], allow: Allow) => Promise<void>;

/** `play` returns what is wrong, or null. The sessions are saved in a folder with the name `kept`. */
export async function measureAll<T extends { key: string }>(kept: string, all: readonly T[], play: (task: T, ask: Ask) => Promise<string | null>): Promise<never> {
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
  const wanted = options.only.split(",").filter(Boolean);
  const unknown = wanted.filter((key) => !all.some((task) => task.key === key));
  if (unknown.length > 0) fail(`There is no task ${unknown.join(", ")}. There are: ${all.map(({ key }) => key).join(", ")}`);
  const tasks = all.filter(({ key }) => wanted.length === 0 || wanted.includes(key));
  const name = options.model || (await firstModel(options.url));
  const folder = join(tmpdir(), kept, name.replace(/[^\w.-]+/g, "_"));
  mkdirSync(folder, { recursive: true });

  const results: Result[] = [];
  console.log(`${name}, ${tasks.length} tasks`);
  for (let time = 1; time <= Number(options.times); time++) {
    for (const task of tasks) {
      const result = await measure(task, time);
      results.push(result);
      const { problem, seconds, toolCalls, mistakes, hadToGoOn } = result;
      const about = [`${seconds} s`, `${toolCalls} tool calls`, mistakes > 0 && `${mistakes} refused`, hadToGoOn && "asked first"].filter(Boolean).join(", ");
      console.log(`${problem === null ? "ok   " : "WRONG"} ${task.key.padEnd(18)} ${about}${problem === null ? "" : `\n      ${problem}`}`);
    }
  }
  const right = results.filter(({ problem }) => problem === null).length;
  const mean = (of: (result: Result) => number) => Math.round(results.reduce((total, result) => total + of(result), 0) / results.length);
  console.log(`\n${right} of ${results.length} are right. ${mean(({ seconds }) => seconds)} s and ${mean(({ tokens }) => tokens)} written tokens for each`);
  writeFileSync(join(folder, "results.json"), JSON.stringify(results, null, 2));
  console.log(`The sessions are in ${folder}`);
  process.exit(0);

  async function measure(task: T, time: number): Promise<Result> {
    const files = mkdtempSync(join(tmpdir(), `${kept}-pi-`));
    const log: string[] = [];
    const result: Result = { task: task.key, problem: null, seconds: 0, toolCalls: 0, mistakes: 0, tokens: 0, hadToGoOn: false };
    const program = pi({ folder: files, config: join(files, "config") });
    /** The session, which Pi goes on from. */
    const entries: SessionEntry[] = [];
    const definition = { name: "Helper", model: { provider: "x" }, instructions: "", thinking: "" };
    const work = await program.open({ agent: "x/agent", definition, entries: () => entries, pictureOf: () => null });
    const ask: Ask = async (text, tools, allow) => {
      result.hadToGoOn ||= text === GO_ON;
      log.push(`# ${text}`);
      let part = "";
      const write = (kind: string) => (chunk: string) => {
        if (part !== kind) log.push(`\n[${kind}] `);
        part = kind;
        log.push(chunk);
      };
      const id = newId();
      entries.push({ id, turn: id, time: Date.now(), message: { text } });
      const turn: Turn = {
        id,
        text,
        pictures: [],
        pictureOf: () => null,
        thinking: "",
        entries: contextOf(entries),
        model: { url: options.url, format: "openai", name, context: Number(options.context), images: false, thinking: [], token: process.env.MODEL_TOKEN ?? "" },
        isRetry: false,
        access: { ownTools: "off", folder: "", tools, skills: [SKILL] },
        answer: {
          text: write("says"),
          thinking: write("thinks"),
          usage: ({ output }) => void (result.tokens += output),
          tool: (tool, args) => {
            result.toolCalls++;
            part = "";
            log.push(`\n[${tool}] ${JSON.stringify(args)}`);
            return {
              done: (output) => void log.push(`\n  → ${output}`),
              failed: (message) => (result.mistakes++, void log.push(`\n  ✗ ${message}`)),
            };
          },
          systemPrompt: () => {},
          summary: () => {},
          data: (name, items) => void entries.push({ id: newId(), turn: id, time: Date.now(), data: { [name]: [...items] } }),
        },
        allow,
        request: async () => "",
        saved: async () => {},
        signal: AbortSignal.timeout(Number(options.minutes) * 60_000),
      };
      const begin = performance.now();
      try {
        await work.run(turn);
      } finally {
        result.seconds = Math.round(result.seconds * 10 + (performance.now() - begin) / 100) / 10;
        log.push("\n\n");
      }
    };
    try {
      result.problem = await play(task, ask);
    } catch (error) {
      result.problem = `it did not end: ${(error as Error).message}`;
    } finally {
      work.close?.();
      rmSync(files, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
    log.push(`\n${result.problem ?? "This is right."}\n`);
    writeFileSync(join(folder, `${task.key}-${time}.txt`), log.join(""));
    return result;
  }
}

async function firstModel(url: string): Promise<string> {
  const response = await fetch(`${url}/models`).catch(() => null);
  if (!response?.ok) fail(`No model provider answers at ${url}. Start one, or give another address with --url`);
  const { data } = (await response!.json()) as { data?: { id: string }[] };
  if (!data?.[0]) fail(`The server at ${url} has no model`);
  if (data!.length > 1) fail(`Choose one with --model: ${data!.map(({ id }) => id).join(", ")}`);
  return data![0]!.id;
}

function fail(text: string): never {
  console.error(text);
  process.exit(2);
}
