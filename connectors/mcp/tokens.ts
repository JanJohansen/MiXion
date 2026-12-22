// The tokens of MCP clients. Only their hashes are kept, so nobody can read a token here.

import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Without salt, since a token is random and cannot be guessed. */
const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

export class Tokens {
  readonly #file: string;
  /** By the key of the MCP client. */
  readonly #hashes: Map<string, string>;

  constructor(folder: string) {
    mkdirSync(folder, { recursive: true });
    this.#file = join(folder, "tokens.json");
    this.#hashes = new Map(Object.entries(read(this.#file)));
  }

  /** The key of the MCP client that has this token. */
  find(token: string): string | undefined {
    if (!token) return undefined;
    const hash = hashOf(token);
    for (const [key, known] of this.#hashes) if (known === hash) return key;
    return undefined;
  }

  has(key: string): boolean {
    return this.#hashes.has(key);
  }

  make(key: string): string {
    const token = `mixion_${randomBytes(32).toString("base64url")}`;
    this.#hashes.set(key, hashOf(token));
    this.#save();
    return token;
  }

  remove(key: string): void {
    if (this.#hashes.delete(key)) this.#save();
  }

  /** Forgets those of agents that were removed while this program was away. */
  keepOnly(keys: readonly string[]): void {
    for (const key of [...this.#hashes.keys()]) if (!keys.includes(key)) this.remove(key);
  }

  #save(): void {
    const waiting = `${this.#file}.new`;
    writeFileSync(waiting, JSON.stringify(Object.fromEntries(this.#hashes), null, 1), { mode: 0o600 });
    renameSync(waiting, this.#file);
  }
}

function read(file: string): Record<string, string> {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  return JSON.parse(text);
}
