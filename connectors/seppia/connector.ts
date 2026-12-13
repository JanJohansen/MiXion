// Starts and stops Seppia, and tells what it is doing (DESIGN 14.6).

import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import type { Hub } from "@mixion/sdk";
import { argumentsFor, type Settings } from "./command";
import { SERVER } from "./types";

export interface ConnectorOptions extends Settings {
  log?: (text: string) => void;
  /** What tests run instead of Seppia. */
  command?: string[];
  /** Times that tests make shorter. */
  pollMs?: number;
  retryMs?: number;
}

type Found = { models: Record<string, Model>; isBusy: boolean; waiting: number };
type Model = { name: string; context: number; images: boolean };

const LONGEST_WAIT = 5 * 60_000;
/** If it stops after this long, it did work, so it is worth trying again. */
const WORKED_MS = 60_000;

export async function startConnector(hub: Hub, options: ConnectorOptions): Promise<{ stop(): Promise<void> }> {
  const { model, program, port, log = console.log, pollMs = 2000, retryMs = 5000 } = options;
  const url = `http://127.0.0.1:${port}`;
  const server = await hub.share(await hub.defineType(SERVER), {
    key: "server",
    name: "Seppia",
    // It is also remembered whether it should be on.
    persist: true,
  });
  const { ins, outs, events, calls } = server;

  let child: Bun.Subprocess<"pipe", "pipe", "pipe"> | null = null;
  let isWanted = ins.on.value === true;
  let isStopped = false;
  /** Whether it stops because we asked it to. */
  let isEnding = false;
  let failures = 0;
  let lastLine = "";
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  function show(status: "stopped" | "starting" | "running" | "failed", problem = "", found?: Found, outside = false) {
    const isOn = status === "running";
    outs.status.set(status);
    outs.on.set(isOn);
    outs.outside.set(isOn && outside);
    outs.problem.set(problem);
    outs.url.set(isOn ? `${url}/v1` : "");
    outs.models.set(found?.models ?? {});
    outs.busy.set(found?.isBusy ?? false);
    outs.waiting.set(found?.waiting ?? 0);
  }

  function fail(problem: string): void {
    log(problem);
    show("failed", problem);
  }

  function start(): void {
    if (child || isStopped) return;
    clearTimeout(retryTimer);
    const path = Bun.which(program);
    if (!options.command && !path) return fail(`The program ${program} was not found`);
    if (!options.command && !existsSync(model)) return fail(`The model ${model} was not found`);
    let command: string[];
    try {
      command = [...(options.command ?? [path!]), ...argumentsFor(options)];
    } catch (error) {
      return fail((error as Error).message);
    }
    lastLine = "";
    show("starting");
    const startedAt = Date.now();
    const started = Bun.spawn([process.execPath, `${import.meta.dir}/guard.ts`, ...command], {
      env: environment(),
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    child = started;
    for (const stream of [started.stdout, started.stderr]) {
      createInterface({ input: Readable.fromWeb(stream as never) }).on("line", (line) => {
        // Without colours, which are meant for a terminal.
        const text = Bun.stripANSI(line).trimEnd();
        if (!text) return;
        lastLine = text;
        events.line.emit({ text });
      });
    }
    void started.exited.then((code) => {
      child = null;
      const wasAsked = isEnding;
      isEnding = false;
      if (isStopped) return;
      if (wasAsked) {
        show("stopped");
        // It is restarting, or has been switched on again in the meantime.
        return void update();
      }
      const hasWorked = Date.now() - startedAt > WORKED_MS;
      fail(`Seppia stopped with code ${code}${lastLine && `: ${lastLine}`}`);
      // Otherwise something is wrong with the settings, and trying again does not help.
      if (!hasWorked) return;
      retryTimer = setTimeout(update, Math.min(LONGEST_WAIT, retryMs * 2 ** failures++));
    });
  }

  async function end(): Promise<void> {
    clearTimeout(retryTimer);
    const running = child;
    if (!running) return;
    isEnding = true;
    running.stdin.end();
    await running.exited;
  }

  /** Makes it as it should be. Somebody else may have started it already, and two would not fit. */
  async function update(): Promise<void> {
    if (isStopped) return;
    if (!isWanted) {
      if (child) return end();
      return look();
    }
    if (child) return;
    const found = await ask(url);
    if (!isWanted || isStopped || child) return;
    if (found === "silent") return fail(`Something on port ${port} does not answer`);
    if (found === "other") return fail(`Port ${port} is used by another program`);
    if (found) return show("running", "", found, true);
    start();
  }

  /** Asks how it is. While a model is being read, it does not answer. */
  async function look(): Promise<void> {
    const before = child;
    const found = await ask(url);
    if (isStopped || before !== child || found === "silent") return;
    if (found && found !== "other") {
      if (child && outs.status.value === "starting") log("Seppia is ready");
      const problem = isWanted || child ? "" : "It was started outside MiXion, so it must be stopped there";
      return show("running", problem, found, !child);
    }
    if (child) return;
    if (!isWanted) return show("stopped");
    if (outs.status.value === "failed") return;
    // It was somebody else's, and is gone.
    start();
  }

  let isPolling = false;
  const poll = async () => {
    if (isPolling) return;
    isPolling = true;
    await look();
    isPolling = false;
  };

  ins.on.onChange((on: boolean | null) => {
    isWanted = on === true;
    failures = 0;
    void update();
  });
  calls.restart.handle(async () => {
    if (outs.outside.value) throw new Error("It was started outside MiXion, so it must be restarted there");
    if (!isWanted) throw new Error("It is switched off");
    failures = 0;
    // It starts again by itself when it has stopped, since it is still wanted.
    if (child) await end();
    else await update();
  });

  show("stopped");
  await update();
  const timer = setInterval(poll, pollMs);

  return {
    async stop() {
      isStopped = true;
      clearInterval(timer);
      await end();
    },
  };
}

/** Without what is only for the connector, such as its key. */
function environment(): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("MIXION_")));
}

/** Null if nothing is there, "silent" if it takes too long to answer, and "other" if it is not Seppia. */
async function ask(url: string): Promise<Found | "other" | "silent" | null> {
  const get = async (path: string) => {
    const answer = await fetch(`${url}${path}`, { signal: AbortSignal.timeout(2000) });
    return answer.ok ? ((await answer.json()) as any) : null;
  };
  try {
    const [health, list] = await Promise.all([get("/health"), get("/v1/models")]);
    const models: any[] = Array.isArray(list?.data) ? list.data : [];
    if (health?.status !== "ok" || !models.some(({ owned_by }) => owned_by === "seppia")) return "other";
    return {
      isBusy: health.running === true,
      waiting: Number(health.waiting) || 0,
      models: Object.fromEntries(
        models.map(({ id, max_model_len, input_modalities }) => [
          id,
          { name: id, context: Number(max_model_len) || 0, images: input_modalities?.includes("image") === true },
        ]),
      ),
    };
  } catch (error) {
    if ((error as Error).name === "TimeoutError") return "silent";
    // Something is there, but it does not speak JSON.
    return error instanceof SyntaxError ? "other" : null;
  }
}
