// Flows and functions were files before the hub could save objects. They are taken over once.

import { existsSync, readdirSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";

const ENDING = ".json";

export class OldFiles<T> {
  readonly #folder: string;
  readonly found = new Map<string, T>();

  constructor(folder: string, onProblem: (text: string) => void) {
    this.#folder = folder;
    if (!existsSync(folder)) return;
    for (const file of readdirSync(folder)) {
      if (!file.endsWith(ENDING)) continue;
      try {
        this.found.set(file.slice(0, -ENDING.length), JSON.parse(readFileSync(join(folder, file), "utf8")));
      } catch (error) {
        onProblem(`${file} is not used: ${(error as Error).message}`);
      }
    }
  }

  /** The files are kept, but not read again. */
  finish(): void {
    if (existsSync(this.#folder)) renameSync(this.#folder, `${this.#folder}-moved-to-the-hub`);
  }
}
