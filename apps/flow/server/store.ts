// Each flow is a file of its own, which can be read, copied and compared.

import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ENDING = ".json";
const SAVE_DELAY_MS = 300;

/** Keeps JSON files in one folder. The names must be valid as file names. */
export class FileStore<T> {
  readonly #waiting = new Map<string, { read: () => T; timer: ReturnType<typeof setTimeout> }>();

  constructor(readonly folder: string) {}

  load(onProblem: (text: string) => void): Map<string, T> {
    mkdirSync(this.folder, { recursive: true });
    const found = new Map<string, T>();
    for (const file of readdirSync(this.folder)) {
      if (!file.endsWith(ENDING)) continue;
      const path = join(this.folder, file);
      try {
        found.set(file.slice(0, -ENDING.length), JSON.parse(readFileSync(path, "utf8")));
      } catch (error) {
        onProblem(`${path} is not used: ${(error as Error).message}`);
      }
    }
    return found;
  }

  /** Saves in a moment, since changes often come together. */
  saveSoon(name: string, read: () => T): void {
    this.#forget(name);
    const timer = setTimeout(() => this.save(name, read()), SAVE_DELAY_MS);
    this.#waiting.set(name, { read, timer });
  }

  save(name: string, content: T): void {
    this.#forget(name);
    const path = join(this.folder, name + ENDING);
    // Never leaves half a file behind.
    writeFileSync(`${path}.new`, `${JSON.stringify(content, null, 2)}\n`);
    renameSync(`${path}.new`, path);
  }

  remove(name: string): void {
    this.#forget(name);
    rmSync(join(this.folder, name + ENDING), { force: true });
  }

  /** Saves what is waiting. Call it before the program ends. */
  flush(): void {
    for (const [name, { read }] of [...this.#waiting]) this.save(name, read());
  }

  #forget(name: string): void {
    clearTimeout(this.#waiting.get(name)?.timer);
    this.#waiting.delete(name);
  }
}
