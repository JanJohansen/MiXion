// What the hub remembers across restarts: links, persistent objects, objects with recorded
// history, the objects and types that they involve, and the devices that have been approved.

import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { completePermissions, type StoredState, type StoredValues } from "@mixion/core";
import type { StoredAgent, StoredDevice } from "./devices";

const TABLES = ["types", "objects", "links", "recorded", "mandates"] as const;
const SCHEMA_VERSION = 6;

/** The data has other names than this version (docs/REFACTORING.md), and a program must convert it. */
export class OldDataError extends Error {}

export class Store {
  readonly #db: Database;

  /** Without a file, nothing is kept. */
  constructor(file = ":memory:") {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    this.#db = new Database(file, { create: true });
    const { user_version } = this.#db.query("PRAGMA user_version").get() as { user_version: number };
    if (user_version > SCHEMA_VERSION) {
      this.#db.close();
      throw new Error(`${file} was made by a newer version of MiXion`);
    }
    if (user_version > 0 && user_version < SCHEMA_VERSION) {
      this.#db.close();
      throw new OldDataError(`${file} was made by an earlier version of MiXion, with other names. Stop MiXion, and run: bun mixion convert`);
    }
    this.#db.run("PRAGMA journal_mode = WAL");
    for (const table of TABLES) {
      this.#db.run(`CREATE TABLE IF NOT EXISTS ${table} (position INTEGER PRIMARY KEY, data TEXT NOT NULL)`);
    }
    this.#db.run("CREATE TABLE IF NOT EXISTS devices (uid TEXT PRIMARY KEY, data TEXT NOT NULL)");
    this.#db.run("CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, data TEXT NOT NULL)");
    this.#db.run("CREATE TABLE IF NOT EXISTS object_values (object TEXT PRIMARY KEY, data TEXT NOT NULL)");
    this.#db.run(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }

  load(): StoredState {
    const read = (table: string) =>
      (this.#db.query(`SELECT data FROM ${table} ORDER BY position`).all() as { data: string }[]).map(
        ({ data }) => JSON.parse(data),
      );
    const rows = this.#db.query("SELECT object, data FROM object_values").all() as { object: string; data: string }[];
    const values = Object.fromEntries(rows.map(({ object, data }) => [object, JSON.parse(data) as StoredValues]));
    const [types, objects, links, recorded, mandates] = TABLES.map(read) as any[][];
    return { types, objects, links, recorded, mandates, values } as StoredState;
  }

  /** Replaces everything but the values. There are few links, and they seldom change. */
  save(state: StoredState): void {
    this.#db.transaction(() => {
      for (const table of TABLES) {
        this.#db.run(`DELETE FROM ${table}`);
        const insert = this.#db.prepare(`INSERT INTO ${table} (position, data) VALUES (?, ?)`);
        (state[table] ?? []).forEach((item, position) => insert.run(position, JSON.stringify(item)));
        insert.finalize(); // Otherwise the file stays open after close().
      }
    })();
  }

  /** The values of persistent objects, as JSON. Null removes them. */
  saveValues(changes: ReadonlyMap<string, string | null>): void {
    this.#db.transaction(() => {
      for (const [object, data] of changes) {
        if (data === null) this.#db.run("DELETE FROM object_values WHERE object = ?", [object]);
        else this.#db.run("INSERT OR REPLACE INTO object_values (object, data) VALUES (?, ?)", [object, data]);
      }
    })();
  }

  loadDevices(): StoredDevice[] {
    const rows = this.#db.query("SELECT data FROM devices").all() as { data: string }[];
    // What was saved by an earlier version may lack a permission that is new.
    return rows.map(({ data }) => {
      const device = JSON.parse(data) as StoredDevice;
      const { permissions, answered } = device;
      return { ...device, permissions: completePermissions(permissions), answered: completePermissions(answered) };
    });
  }

  saveDevice(device: StoredDevice): void {
    this.#db.run("INSERT OR REPLACE INTO devices (uid, data) VALUES (?, ?)", [device.uid, JSON.stringify(device)]);
  }

  deleteDevice(uid: string): void {
    this.#db.run("DELETE FROM devices WHERE uid = ?", [uid]);
  }

  loadAgents(): StoredAgent[] {
    const rows = this.#db.query("SELECT data FROM agents").all() as { data: string }[];
    return rows.map(({ data }) => {
      const agent = JSON.parse(data) as StoredAgent;
      return { ...agent, permissions: completePermissions(agent.permissions) };
    });
  }

  saveAgent(agent: StoredAgent): void {
    this.#db.run("INSERT OR REPLACE INTO agents (id, data) VALUES (?, ?)", [agent.id, JSON.stringify(agent)]);
  }

  deleteAgent(id: string): void {
    this.#db.run("DELETE FROM agents WHERE id = ?", [id]);
  }

  close(): void {
    this.#db.close();
  }
}
