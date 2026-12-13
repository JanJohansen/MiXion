// Keeps a program running in its own process.

import { createInterface } from "node:readline";
import { Readable } from "node:stream";

const MAX_DELAY_MS = 30_000;
/** A program that has run for this long is considered healthy again. */
const HEALTHY_MS = 60_000;
const STOP_MS = 3000;

export type ProcessStatus = "running" | "restarting" | "stopped";

export interface SupervisorOptions {
  name: string;
  command: string[];
  cwd?: string;
  /** Asked for each time it starts. */
  env?: () => Record<string, string>;
  /** The wait before the first restart. It doubles each time. */
  firstDelayMs?: number;
  onStatus?(status: ProcessStatus, restarts: number, exitCode: number | null): void;
  onOutput?(line: string): void;
}

export class Supervisor {
  readonly #options: SupervisorOptions;
  #process: Bun.Subprocess<"pipe", "pipe", "pipe"> | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #failures = 0;
  #restarts = 0;
  #isStopping = false;

  constructor(options: SupervisorOptions) {
    this.#options = options;
    this.#start();
  }

  get pid(): number | undefined {
    return this.#process?.pid;
  }

  /** Stops the program if it runs, and starts it at once. */
  async restart(): Promise<void> {
    await this.stop();
    this.#isStopping = false;
    this.#failures = 0;
    this.#restarts++;
    this.#start();
  }

  async stop(): Promise<void> {
    this.#isStopping = true;
    clearTimeout(this.#timer);
    const process = this.#process;
    if (!process) return;
    // The program stops when its input ends. That works on every system, and also happens by
    // itself if the Host is killed.
    process.stdin.end();
    const timer = setTimeout(() => process.kill(), STOP_MS);
    await process.exited;
    clearTimeout(timer);
  }

  #start(): void {
    const { command, cwd, env, onStatus } = this.#options;
    const startedAt = Date.now();
    const child = Bun.spawn(command, {
      ...(cwd && { cwd }),
      env: { ...process.env, ...env?.(), MIXION_STOP_WITH_STDIN: "1" },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    this.#process = child;
    this.#forward(child.stdout);
    this.#forward(child.stderr);
    onStatus?.("running", this.#restarts, null);

    void child.exited.then((code) => {
      this.#process = null;
      if (this.#isStopping || code === 0) return onStatus?.("stopped", this.#restarts, code);
      if (Date.now() - startedAt > HEALTHY_MS) this.#failures = 0;
      const first = this.#options.firstDelayMs ?? 500;
      const delay = Math.min(MAX_DELAY_MS, first * 2 ** this.#failures++);
      onStatus?.("restarting", this.#restarts, code);
      this.#timer = setTimeout(() => {
        this.#restarts++;
        this.#start();
      }, delay);
    });
  }

  #forward(stream: ReadableStream): void {
    const { name, onOutput = (line) => console.log(`[${name}] ${line}`) } = this.#options;
    createInterface({ input: Readable.fromWeb(stream as never) }).on("line", onOutput);
  }
}
