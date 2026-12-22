// What has been recorded, in SQLite (DESIGN 6.5).
//
// Besides the entries, it keeps the periods in which each port was recorded. The time between
// two periods is a gap. A change is written together with others that come within half a second.

import { Database, type Statement } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { type Entry, type Gap, type HistoryPage, type HistoryQuery, type Json, MixionError } from "@mixion/sdk";

const SCHEMA_VERSION = 2;
const FLUSH_MS = 500;
/** How precisely a period ends if this program is killed. */
const ALIVE_MS = 5000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The hub has other things to do than to pass on large pages. */
const PAGE_BYTES = 200_000;
/** Removing old entries is divided, so that new ones do not have to wait for it. */
const REMOVE_AT_ONCE = 20_000;

const SCHEMA = `
  CREATE TABLE ports (
    id INTEGER PRIMARY KEY, object TEXT NOT NULL, port TEXT NOT NULL, keep_days INTEGER NOT NULL,
    UNIQUE (object, port)
  );
  CREATE TABLE runs (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
  CREATE TABLE entries (
    port INTEGER NOT NULL, time INTEGER NOT NULL, run INTEGER NOT NULL, seq INTEGER NOT NULL, value TEXT NOT NULL,
    PRIMARY KEY (port, time, run, seq)
  ) WITHOUT ROWID;
  CREATE TABLE periods (
    port INTEGER NOT NULL, start INTEGER NOT NULL, end INTEGER, was_lost INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (port, start)
  ) WITHOUT ROWID;
  CREATE TABLE alive (id INTEGER PRIMARY KEY CHECK (id = 1), time INTEGER NOT NULL);
`;

/** What the store knows about a port. */
export interface RecordedPort {
  id: number;
  object: string;
  port: string;
  keepDays: number;
}

interface Period {
  /** Null while it is being recorded. */
  end: number | null;
  /** It ended because the port went away, and not because this program did. */
  wasLost: boolean;
}

type Position = { time: number; run: number; seq: number };
type Row = Position & { name: string; value: string };

const COLUMNS = `SELECT entries.time, entries.run, entries.seq, entries.value, runs.name
  FROM entries JOIN runs ON runs.id = entries.run`;

export class HistoryStore {
  readonly #db: Database;
  readonly #statements = new Map<string, Statement>();
  readonly #runs = new Map<string, number>();
  #waiting: [port: number, time: number, run: number, seq: number, value: string][] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;
  readonly #heartbeat: ReturnType<typeof setInterval>;

  /** Without a file, nothing is kept. `now` gives the time according to the hub. */
  constructor(
    file = ":memory:",
    readonly now: () => number = Date.now,
    readonly pageEntries = 1000,
  ) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    this.#db = new Database(file, { create: true });
    const { user_version: version } = this.#db.query("PRAGMA user_version").get() as { user_version: number };
    if (version > SCHEMA_VERSION) {
      this.#db.close();
      throw new Error(`${file} was made by a newer version of MiXion`);
    }
    if (version > 0 && version < SCHEMA_VERSION) {
      this.#db.close();
      throw new Error(`${file} was made by an earlier version of MiXion, with other names. Stop MiXion, and run: bun mixion convert`);
    }
    if (version === 0) {
      this.#db.run("PRAGMA auto_vacuum = INCREMENTAL"); // Only works before there are tables.
      this.#db.run("PRAGMA journal_mode = WAL");
      this.#db.transaction(() => {
        this.#db.run(SCHEMA);
        this.#db.run(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      })();
    }
    // The last half second may be lost if the power fails, but the file is always whole.
    this.#db.run("PRAGMA synchronous = NORMAL");
    // This program was killed, so nobody has ended the periods.
    this.#run("UPDATE periods SET end = MAX(start, (SELECT time FROM alive)) WHERE end IS NULL");
    this.#stayAlive();
    this.#heartbeat = setInterval(() => this.#stayAlive(), ALIVE_MS);
  }

  ports(): RecordedPort[] {
    return this.#all<RecordedPort>("SELECT id, object, port, keep_days AS keepDays FROM ports ORDER BY object, port");
  }

  find(object: string, port: string): RecordedPort | null {
    const sql = "SELECT id, object, port, keep_days AS keepDays FROM ports WHERE object = ? AND port = ?";
    return this.#get<RecordedPort>(sql, object, port);
  }

  /** Makes room for a port, or changes for how long its history is kept. */
  keep(object: string, port: string, keepDays: number): RecordedPort {
    this.#run(
      `INSERT INTO ports (object, port, keep_days) VALUES (?, ?, ?)
       ON CONFLICT (object, port) DO UPDATE SET keep_days = excluded.keep_days`,
      object,
      port,
      keepDays,
    );
    return this.find(object, port)!;
  }

  /** Forgets a port and everything about it. */
  remove({ id }: RecordedPort): void {
    this.flush();
    this.#db.transaction(() => {
      this.#run("DELETE FROM entries WHERE port = ?", id);
      this.#run("DELETE FROM periods WHERE port = ?", id);
      this.#run("DELETE FROM ports WHERE id = ?", id);
    })();
  }

  latest({ id }: RecordedPort): Omit<Entry, "value"> | null {
    this.flush();
    const row = this.#get<Row>(`${COLUMNS} WHERE port = ? ORDER BY time DESC, run DESC, seq DESC LIMIT 1`, id);
    return row && { run: row.name, seq: row.seq, time: row.time };
  }

  latestPeriod({ id }: RecordedPort): Period | null {
    const sql = "SELECT end, was_lost AS wasLost FROM periods WHERE port = ? ORDER BY start DESC LIMIT 1";
    const row = this.#get<Period>(sql, id);
    return row && { ...row, wasLost: Boolean(row.wasLost) };
  }

  startPeriod({ id }: RecordedPort, start: number): void {
    this.#run("INSERT OR REPLACE INTO periods (port, start) VALUES (?, ?)", id, start);
  }

  /** Ends the latest period, or continues it if `end` is null. */
  changePeriod({ id }: RecordedPort, { end, wasLost }: Period): void {
    const latest = "(SELECT MAX(start) FROM periods WHERE port = ?)";
    this.#run(`UPDATE periods SET end = ?, was_lost = ? WHERE port = ? AND start = ${latest}`, end, Number(wasLost), id, id);
  }

  add({ id }: RecordedPort, { run, seq, time, value }: Entry): void {
    this.#waiting.push([id, time, this.#runId(run), seq, JSON.stringify(value)]);
    this.#timer ??= setTimeout(() => this.flush(), FLUSH_MS);
  }

  /** Writes what is waiting. */
  flush(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#waiting.length === 0) return;
    const entries = this.#waiting;
    this.#waiting = [];
    const insert = this.#prepare("INSERT OR REPLACE INTO entries (port, time, run, seq, value) VALUES (?, ?, ?, ?, ?)");
    this.#db.transaction(() => {
      for (const entry of entries) insert.run(...entry);
      this.#stayAlive(); // So that a gap does not begin before the last entry.
    })();
  }

  /** A page of entries and gaps, oldest first. `last` and `cursor` work as in DESIGN 6.4. */
  read(object: string, port: string, query: HistoryQuery): HistoryPage {
    const found = this.find(object, port);
    if (!found || !this.latestPeriod(found)) throw new MixionError("no_history", `${object}#${port} is not recorded`);
    this.flush();
    const { id } = found;
    const { last, cursor, from = 0, to = Number.MAX_SAFE_INTEGER } = query;
    let start: Position = { time: from, run: 0, seq: 0 };
    /** From when the page must tell about gaps. */
    let begin = query.from ?? this.#firstPeriod(id) ?? 0;
    if (cursor) {
      start = readCursor(cursor);
      begin = start.time;
    } else if (last !== undefined) {
      if (!(last > 0)) return { entries: [], next: "" };
      const nth = this.#nthLatest(id, Math.floor(last), from, to);
      // With fewer entries than that, it is the whole period.
      const first = nth ?? (query.from === undefined ? this.#nthLatest(id, 1, from, to, "ASC") : null);
      if (first) begin = first.time;
      else if (query.from === undefined) return { entries: [], next: "" };
      start = nth ?? start;
    }

    const rows: Row[] = [];
    let next: Row | undefined;
    let bytes = 0;
    const sql = `${COLUMNS} WHERE port = ? AND (time, run, seq) >= (?, ?, ?) AND time < ? ORDER BY time, run, seq LIMIT ?`;
    for (const row of this.#all<Row>(sql, id, start.time, start.run, start.seq, to, this.pageEntries + 1)) {
      bytes += row.value.length + 60;
      if (rows.length === this.pageEntries || (rows.length > 0 && bytes > PAGE_BYTES)) {
        next = row;
        break;
      }
      rows.push(row);
    }

    // The page covers the time until the first entry on the next page.
    const end = next ? next.time : Math.min(to, this.now());
    const entries = mergeGaps(rows.map(toEntry), this.#gaps(id, begin, end));
    return { entries, next: next ? `${next.time}.${next.run}.${next.seq}` : "" };
  }

  /**
   * Removes what is too old. Returns false if there is more to do, and "empty" if nothing is
   * left. `hasValue` is false for events. A value lasts until the next one, so the latest one
   * before the limit is still true after it, and is kept.
   */
  cleanUp({ id, keepDays }: RecordedPort, hasValue: boolean): boolean | "empty" {
    this.flush();
    let limit = this.now() - keepDays * DAY_MS;
    this.#run("DELETE FROM periods WHERE port = ? AND end < ?", id, limit);
    const first = this.#firstPeriod(id);
    if (first !== null && first <= limit) {
      this.#run("UPDATE periods SET start = ? WHERE port = ? AND start = ?", limit, id, first);
      const inEffect = "SELECT time FROM entries WHERE port = ? AND time <= ? ORDER BY time DESC LIMIT 1";
      if (hasValue) limit = this.#get<{ time: number }>(inEffect, id, limit)?.time ?? limit;
    }
    const nth = "SELECT time FROM entries WHERE port = ? AND time < ? ORDER BY time LIMIT 1 OFFSET ?";
    const part = this.#get<{ time: number }>(nth, id, limit, REMOVE_AT_ONCE);
    // If very many are in the same millisecond, they go together.
    this.#run("DELETE FROM entries WHERE port = ? AND time < ?", id, part ? part.time + 1 : limit);
    if (part) return false;
    return first === null && !this.#get("SELECT 1 FROM entries WHERE port = ? LIMIT 1", id) ? "empty" : true;
  }

  /** Gives the space of what has been removed back to the disk. */
  shrink(): void {
    this.#db.run("PRAGMA incremental_vacuum");
  }

  /** How much space it takes, in bytes. */
  get size(): number {
    const read = (name: string) => Object.values(this.#db.query(`PRAGMA ${name}`).get() as object)[0] as number;
    return read("page_count") * read("page_size");
  }

  close(): void {
    clearInterval(this.#heartbeat);
    this.flush();
    this.#stayAlive();
    for (const statement of this.#statements.values()) statement.finalize();
    this.#statements.clear();
    this.#db.close();
  }

  #stayAlive(): void {
    this.#run("INSERT OR REPLACE INTO alive (id, time) VALUES (1, ?)", this.now());
  }

  #runId(name: string): number {
    const known = this.#runs.get(name);
    if (known) return known;
    this.#run("INSERT OR IGNORE INTO runs (name) VALUES (?)", name);
    const { id } = this.#get<{ id: number }>("SELECT id FROM runs WHERE name = ?", name)!;
    this.#runs.set(name, id);
    return id;
  }

  /** Where the last `count` entries in the period begin, or null if there are fewer. */
  #nthLatest(port: number, count: number, from: number, to: number, order = "DESC"): Position | null {
    const sql = `SELECT time, run, seq FROM entries WHERE port = ? AND time >= ? AND time < ?
      ORDER BY time ${order}, run ${order}, seq ${order} LIMIT 1 OFFSET ?`;
    return this.#get<Position>(sql, port, from, to, count - 1);
  }

  #firstPeriod(port: number): number | null {
    return this.#get<{ start: number }>("SELECT start FROM periods WHERE port = ? ORDER BY start LIMIT 1", port)?.start ?? null;
  }

  /** The time between `from` and `to` that no period covers. */
  #gaps(port: number, from: number, to: number): Gap[] {
    const periods = this.#all<{ start: number; end: number | null }>(
      "SELECT start, end FROM periods WHERE port = ? AND (end IS NULL OR end > ?) AND start < ? ORDER BY start",
      port,
      from,
      to,
    );
    const gaps: Gap[] = [];
    let covered = from;
    for (const { start, end } of periods) {
      if (start > covered) gaps.push({ gap: true, from: covered, to: start });
      covered = Math.max(covered, end ?? Infinity);
    }
    if (covered < to) gaps.push({ gap: true, from: covered, to });
    return gaps;
  }

  #prepare(sql: string): Statement {
    let statement = this.#statements.get(sql);
    if (!statement) this.#statements.set(sql, (statement = this.#db.prepare(sql)));
    return statement;
  }

  #run(sql: string, ...values: (string | number | null)[]): void {
    this.#prepare(sql).run(...values);
  }
  #get<T>(sql: string, ...values: (string | number | null)[]): T | null {
    return this.#prepare(sql).get(...values) as T | null;
  }
  #all<T>(sql: string, ...values: (string | number | null)[]): T[] {
    return this.#prepare(sql).all(...values) as T[];
  }
}

const toEntry = ({ name, seq, time, value }: Row): Entry => ({ run: name, seq, time, value: JSON.parse(value) as Json });

function readCursor(cursor: string): Position {
  const [time, run, seq] = cursor.split(".").map(Number);
  if (![time, run, seq].every(Number.isSafeInteger)) throw new MixionError("invalid_value", "The cursor is not valid");
  return { time: time!, run: run!, seq: seq! };
}

/** An entry in the same millisecond as the start of a gap comes first. */
function mergeGaps(entries: Entry[], gaps: Gap[]): (Entry | Gap)[] {
  if (gaps.length === 0) return entries;
  const result: (Entry | Gap)[] = [];
  let at = 0;
  for (const entry of entries) {
    while (gaps[at] && gaps[at]!.to <= entry.time) result.push(gaps[at++]!);
    result.push(entry);
  }
  return [...result, ...gaps.slice(at)];
}
