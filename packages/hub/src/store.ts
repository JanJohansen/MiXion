// What the hub remembers across restarts: links, and the objects and types they involve.

import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { StoredState } from "@mixion/core";

const TABLES = ["types", "objects", "links"] as const;
const SCHEMA_VERSION = 1;

export class Store {
  readonly #db: Database;

  /** Without a file, nothing is kept. */
  constructor(file = ":memory:") {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    this.#db = new Database(file, { create: true });
    this.#db.run("PRAGMA journal_mode = WAL");
    const { user_version } = this.#db.query("PRAGMA user_version").get() as { user_version: number };
    if (user_version > SCHEMA_VERSION) {
      throw new Error(`${file} was made by a newer version of MiXion`);
    }
    for (const table of TABLES) {
      this.#db.run(`CREATE TABLE IF NOT EXISTS ${table} (position INTEGER PRIMARY KEY, data TEXT NOT NULL)`);
    }
    this.#db.run(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }

  load(): StoredState {
    const read = (table: string) =>
      (this.#db.query(`SELECT data FROM ${table} ORDER BY position`).all() as { data: string }[]).map(
        ({ data }) => JSON.parse(data),
      );
    return { types: read("types"), objects: read("objects"), links: read("links") };
  }

  /** Replaces everything. There are few links, and they seldom change. */
  save(state: StoredState): void {
    this.#db.transaction(() => {
      for (const table of TABLES) {
        this.#db.run(`DELETE FROM ${table}`);
        const insert = this.#db.prepare(`INSERT INTO ${table} (position, data) VALUES (?, ?)`);
        state[table].forEach((item, position) => insert.run(position, JSON.stringify(item)));
      }
    })();
  }

  close(): void {
    this.#db.close();
  }
}
