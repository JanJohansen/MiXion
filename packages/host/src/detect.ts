// Runs the `detect` file of a plugin, which finds values for its settings (DESIGN 14.2).

import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { checkValue, isPlainObject, type Json, own } from "@mixion/core";
import { text } from "./about";
import type { Plugin } from "./plugins";
import type { Setting } from "./settings";

export interface Choice {
  value: Json;
  label: string;
  detail: string;
  /** Why it may not work. It is then never filled in by itself. */
  warning: string;
}
/** By the name of the setting. The list is empty if it looked, and found nothing. */
export type Found = Record<string, Choice[]>;

const LONGEST_MS = 20_000;
const MOST_CHOICES = 100;

export function startDetect(
  { folder, detect, settings }: Pick<Plugin, "folder" | "detect" | "settings">,
  values: Record<string, Json>,
  log: (line: string) => void,
  longestMs = LONGEST_MS,
): { found: Promise<Found>; stop(): void } {
  let answer: unknown;
  let isLate = false;
  const child = Bun.spawn([process.execPath, join(import.meta.dir, "run-detect.ts"), detect!], {
    cwd: folder,
    env: { ...process.env, MIXION_SETTINGS: JSON.stringify(values) },
    // It stops when its input ends, also if the Host is killed.
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    serialization: "json",
    ipc: (message) => void (answer = message),
  });
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: Readable.fromWeb(stream as never) }).on("line", log);
  }
  const timer = setTimeout(() => {
    isLate = true;
    child.kill();
  }, longestMs);

  const found = child.exited.then((code) => {
    clearTimeout(timer);
    if (isLate) throw new Error(`It had not finished after ${longestMs / 1000} seconds`);
    if (!isPlainObject(answer)) throw new Error(`It stopped with code ${code}`);
    if (typeof answer.problem === "string") throw new Error(text(answer.problem) || "It failed");
    return readFound(answer.found, settings);
  });
  return { found, stop: () => child.kill() };
}

/** Checks what a plugin has found. A mistake is an error, so that whoever makes the plugin sees it. */
export function readFound(input: unknown, settings: Record<string, Setting>): Found {
  if (!isPlainObject(input)) throw new Error("It must return an object with a list for each setting");
  return Object.fromEntries(
    Object.entries(input).map(([name, choices]) => {
      const setting = own(settings, name) as Setting | undefined;
      if (!setting) throw new Error(`There is no setting "${name}"`);
      if (setting.isSecret) throw new Error(`"${name}" is secret, so it cannot be found`);
      if (!Array.isArray(choices)) throw new Error(`"${name}" must be a list`);
      const read = choices.slice(0, MOST_CHOICES).map((choice): Choice => {
        if (!isPlainObject(choice)) throw new Error(`"${name}" must be a list of objects with a value`);
        const problem = checkValue(setting.type, choice.value);
        if (problem) throw new Error(`A value for "${name}" ${problem.message}`);
        const label = text(choice.label) || text(String(choice.value));
        return { value: choice.value as Json, label, detail: text(choice.detail), warning: text(choice.warning) };
      });
      return [name, read];
    }),
  );
}
