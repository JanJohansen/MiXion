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
  minuteMs?: number;
  prepareMs?: number;
}

type Found = { models: Record<string, Model>; isBusy: boolean; waiting: number; speed: number; warning: string; lastRequest: string | null };
type Model = { name: string; context: number; images: boolean };

const LONGEST_WAIT = 5 * 60_000;
/** If it stops after this long, it did work, so it is worth trying again. */
const WORKED_MS = 60_000;
/** In tokens per second. A model that fits is many times faster. */
const VERY_SLOW = 5;
/** Fewer tokens than this say nothing about the speed. */
const ENOUGH_TOKENS = 10;
/** It takes these with any model, and does not tell which of them the model knows. */
const THINKING = ["off", "low", "medium", "high", "xhigh"];
/** Below this, Windows begins to move what is on the graphics card in and out. */
const ALMOST_FULL = 512 * 1024 * 1024;
const TURNED_OFF = "Seppia has been turned off";

export async function startConnector(hub: Hub, options: ConnectorOptions): Promise<{ stop(): Promise<void> }> {
  const { model, program, port, log = console.log, pollMs = 2000, retryMs = 5000 } = options;
  // The hub gives up on a call after 30 seconds.
  const { minuteMs = 60_000, prepareMs = 20_000 } = options;
  const url = `http://127.0.0.1:${port}`;
  const server = await hub.share(await hub.defineType(SERVER), {
    key: "server",
    name: "Seppia",
    // The mode is remembered.
    persist: true,
  });
  const { ins, outs, events, calls } = server;

  let child: Bun.Subprocess<"pipe", "pipe", "pipe"> | null = null;
  /** With "auto": somebody has asked for it, and it has not been idle for long enough since. */
  let isNeeded = false;
  let lastUsed = Date.now();
  /** The statistics of the latest request. Null if this Seppia has none. */
  let lastRequest: string | null = null;
  let isStopped = false;
  /** Whether it stops because we asked it to. */
  let isEnding = false;
  let failures = 0;
  let lastLine = "";
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const mode = () => ins.mode.value ?? "auto";
  const isWanted = () => mode() === "on" || (mode() === "auto" && isNeeded);
  const isReady = () => outs.status.value === "running" && !isEnding;

  function show(status: "stopped" | "starting" | "running" | "failed", problem = "", found?: Found, outside = false) {
    const isRunning = status === "running";
    // What takes long to load has not been idle meanwhile.
    if ((isRunning && outs.status.value !== "running") || found?.isBusy || found?.waiting) lastUsed = Date.now();
    // One that was too short to be seen while it was answered.
    if (found && found.lastRequest !== lastRequest) lastUsed = Date.now();
    lastRequest = found?.lastRequest ?? null;
    outs.status.set(status);
    outs.outside.set(isRunning && outside);
    outs.problem.set(problem);
    outs.url.set(isRunning ? `${url}/v1` : "");
    outs.models.set(found?.models ?? {});
    outs.busy.set(found?.isBusy ?? false);
    outs.waiting.set(found?.waiting ?? 0);
    outs.speed.set(found?.speed ?? 0);
    outs.warning.set(found?.warning ?? "");
  }

  function fail(problem: string): void {
    log(problem);
    // With "auto", the next question tries again.
    isNeeded = false;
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
        // Without statistics, what it writes tells about requests that are too short to be seen.
        if (lastRequest === null) lastUsed = Date.now();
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
        // It is restarting, or is wanted again in the meantime.
        return void update();
      }
      const hasWorked = Date.now() - startedAt > WORKED_MS;
      fail(`Seppia stopped with code ${code}${lastLine && `: ${lastLine}`}`);
      // Otherwise something is wrong with the settings, and trying again does not help.
      if (!hasWorked || mode() !== "on") return;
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
    if (!isWanted()) {
      if (child) await end();
      else await look();
      return;
    }
    if (child) return;
    const found = await ask(url);
    if (!isWanted() || isStopped || child) return;
    if (found === "silent") return fail(`Something on port ${port} does not answer`);
    if (found === "other") return fail(`Port ${port} is used by another program`);
    if (found) {
      isNeeded = false;
      return show("running", "", found, true);
    }
    start();
  }

  /** Asks how it is, and returns whether it answered. While a model is being read, it does not. */
  async function look(): Promise<boolean> {
    const before = child;
    const found = await ask(url);
    if (isStopped || before !== child || found === "silent") return false;
    if (found && found !== "other") {
      if (child && outs.status.value === "starting") log("Seppia is ready");
      const problem = mode() === "off" && !child ? "It was started outside MiXion, so it must be stopped there" : "";
      show("running", problem, found, !child);
      return true;
    }
    if (child) return false;
    // What went wrong is shown until it is tried again, or turned off.
    if (outs.status.value === "failed" && mode() !== "off") return false;
    if (!isWanted()) show("stopped");
    // It was somebody else's, and is gone.
    else start();
    return false;
  }

  /** Stops it if nobody has used it for long enough. */
  async function stopIfIdle(): Promise<void> {
    const minutes = ins.stopAfter.value ?? 30;
    if (mode() !== "auto" || !child || !isReady() || minutes === 0) return;
    if (outs.busy.value || outs.waiting.value || Date.now() - lastUsed < minutes * minuteMs) return;
    log(`Seppia stops, since nobody has used it for ${minutes} minutes`);
    isNeeded = false;
    await end();
  }

  let isPolling = false;
  const poll = async () => {
    if (isPolling) return;
    isPolling = true;
    if (await look()) await stopIfIdle();
    isPolling = false;
  };

  ins.mode.onChange(() => {
    // From "on" to "auto", it goes on until it has been idle for long enough.
    isNeeded = child !== null && !isEnding;
    lastUsed = Date.now();
    failures = 0;
    void update();
  });
  calls.prepare.handle(async () => {
    const until = Date.now() + prepareMs;
    if (mode() !== "off" && !isReady()) {
      isNeeded = true;
      await update();
    }
    while (true) {
      lastUsed = Date.now();
      if (mode() === "off") throw new Error(TURNED_OFF);
      if (isReady()) return { isReady: true };
      if (outs.status.value === "failed") throw new Error(outs.problem.value ?? "");
      if (isStopped || Date.now() > until) return { isReady: false };
      await Bun.sleep(50);
    }
  });
  calls.restart.handle(async () => {
    if (outs.outside.value) throw new Error("It was started outside MiXion, so it must be restarted there");
    if (mode() === "off") throw new Error(TURNED_OFF);
    if (!isWanted()) throw new Error("It is not running, and starts when somebody asks a question");
    failures = 0;
    // It starts again by itself when it has stopped, since it is still wanted.
    if (child) await end();
    else await update();
  });

  outs.format.set("openai");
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
    const [health, list, stats] = await Promise.all([
      get("/health"),
      get("/v1/models"),
      get("/v1/stats").catch(() => null), // It works without, so an older one can be used too.
    ]);
    const models: any[] = Array.isArray(list?.data) ? list.data : [];
    if (health?.status !== "ok" || !models.some(({ owned_by }) => owned_by === "seppia")) return "other";
    return {
      isBusy: health.running === true,
      waiting: Number(health.waiting) || 0,
      ...speedIn(stats),
      lastRequest: stats ? JSON.stringify(stats.last_request ?? "none") : null,
      models: Object.fromEntries(
        models.map(({ id, max_model_len, input_modalities }) => [
          id,
          { name: id, context: Number(max_model_len) || 0, images: input_modalities?.includes("image") === true, thinking: THINKING },
        ]),
      ),
    };
  } catch (error) {
    if ((error as Error).name === "TimeoutError") return "silent";
    // Something is there, but it does not speak JSON.
    return error instanceof SyntaxError ? "other" : null;
  }
}

/** How fast the latest answer was, and what to do if that was much too slow. */
export function speedIn(stats: any): { speed: number; warning: string } {
  const { decode_tok_s, generated_tokens } = stats?.last_request ?? {};
  const speed = Math.round((Number(decode_tok_s) || 0) * 10) / 10;
  const { vram_used_bytes: used, vram_total_bytes: total } = stats?.gpu ?? {};
  const isFull = total > 0 && total - used < ALMOST_FULL;
  const isSlow = speed > 0 && speed < VERY_SLOW && generated_tokens >= ENOUGH_TOKENS;
  const warning =
    isSlow && isFull
      ? `The last answer was very slow, with ${speed} tokens per second, and the graphics card is full. The model is probably too large for it. Choose a smaller one in Administration`
      : "";
  return { speed, warning };
}
