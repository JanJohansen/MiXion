// Copies everything that MiXion has stored, also while it is running, and puts it back:
//
//   bun mixion backup [folder]
//   bun mixion restore <folder>
//
// A backup is a folder with the same files as the data folder, so that it can be read without
// MiXion, and does not need room for the history twice. It has `backup.json` when it is complete.

import { Database } from "bun:sqlite";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { connect } from "node:net";
import { basename, dirname, join, resolve, sep } from "node:path";
import { run } from "./add-plugin";
import { findPlugins } from "./plugins";

const FORMAT = 1;
const ABOUT = "backup.json";
const DATA = "data";
const SQLITE_HEADER = "SQLite format 3\0";
/** SQLite's own files, which belong to the database next to them. */
const SQLITE_PARTS = /-(wal|shm|journal)$/;

interface Backup {
  format: number;
  time: string;
  /** Plugins from other repositories. Their code is not in the backup. */
  plugins: { id: string; address: string; commit: string }[];
}

export interface BackUpOptions {
  root: string;
  /** The data folder of MiXion. */
  data: string;
  /** Must not exist yet. */
  folder: string;
}

/** Returns what the person should know about the backup. */
export async function backUp({ root, data, folder }: BackUpOptions): Promise<string[]> {
  if (!existsSync(join(data, "hub.sqlite"))) throw new Error(`There is nothing to back up in ${data}`);
  if (existsSync(folder)) throw new Error(`${folder} exists already`);
  if (isInside(folder, data)) throw new Error("The backup must not be in the data folder");
  const waiting = `${folder}.unfinished`;
  rmSync(waiting, { recursive: true, force: true });
  // It contains the passwords and keys of plugins.
  mkdirSync(waiting, { recursive: true, mode: 0o700 });
  try {
    await copyFolder(data, join(waiting, DATA), copyLive);
    const { plugins, notes } = await otherPlugins(root);
    const about: Backup = { format: FORMAT, time: new Date().toISOString(), plugins };
    writeFileSync(join(waiting, ABOUT), `${JSON.stringify(about, null, 2)}\n`);
    renameSync(waiting, folder);
    return notes;
  } finally {
    rmSync(waiting, { recursive: true, force: true });
  }
}

export interface RestoreOptions {
  root: string;
  data: string;
  folder: string;
  /** Keep what is in the data folder under another name. Without it, the folder must be empty. */
  replace?: boolean;
  /** Where MiXion answers if it is running. */
  ports?: number[];
}

export async function restore({ root, data, folder, replace, ports = [] }: RestoreOptions): Promise<string[]> {
  const about = readAbout(folder);
  await refuseIfRunning(ports);
  const notes: string[] = [];
  const waiting = `${resolve(data)}.unfinished`;
  rmSync(waiting, { recursive: true, force: true });
  const hasData = existsSync(data) && readdirSync(data).length > 0;
  if (hasData && !replace) throw new Error(`${data} is not empty. Use --replace to keep it under another name, and continue`);
  try {
    await copyStored(join(folder, DATA), waiting);
    const old = replaceData(data, waiting);
    if (old) notes.push(`What was there before is in ${old}`);
  } finally {
    rmSync(waiting, { recursive: true, force: true });
  }
  for (const { id, address, commit } of about.plugins) {
    if (existsSync(join(root, "plugins", id))) continue;
    notes.push(
      address
        ? `The plugin ${id} must be installed again: bun mixion plugin add ${address}#${commit} --name ${id}`
        : `The plugin ${id} must be copied to plugins/${id}, since it is in no repository`,
    );
  }
  return notes;
}

/** Copies the data folder of a backup, or another one that nothing uses. */
export async function copyStored(from: string, to: string): Promise<void> {
  await copyFolder(from, to, async (source, target) => {
    copyFileSync(source, target);
    chmodSync(target, 0o600);
  });
}

/** Uses another folder as the data folder. What was there before is kept, and the answer is where. */
export function replaceData(data: string, by: string): string | null {
  const hasData = existsSync(data) && readdirSync(data).length > 0;
  const name = `${resolve(data)}-before-${timeText()}`;
  let old = hasData ? name : null;
  for (let number = 2; old && existsSync(old); number++) old = `${name}-${number}`;
  if (old) renameSync(data, old);
  else rmSync(data, { recursive: true, force: true });
  try {
    renameSync(by, data);
  } catch (error) {
    if (old) renameSync(old, data);
    throw error;
  }
  return old;
}

export async function refuseIfRunning(ports: number[]): Promise<void> {
  for (const port of ports) {
    if (await isAnswering(port)) throw new Error(`MiXion seems to be running, since port ${port} is in use. Stop it first`);
  }
}

/** The data folder in a backup, if that is complete. */
export function dataIn(folder: string): string {
  readAbout(folder);
  return join(folder, DATA);
}

/** "2026-12-13-1405", for names of folders. */
export function timeText(date = new Date()): string {
  const two = (number: number) => String(number).padStart(2, "0");
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join("-");
  return `${day}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;
}

function readAbout(folder: string): Backup {
  const file = join(folder, ABOUT);
  if (!existsSync(file)) throw new Error(`${folder} is not a backup, or it is not complete`);
  const about = JSON.parse(readFileSync(file, "utf8")) as Backup;
  if (!(about.format <= FORMAT)) throw new Error(`${folder} was made by a newer version of MiXion`);
  const isValid = ({ id }: Backup["plugins"][number]) => /^[a-z0-9][a-z0-9-]*$/.test(id);
  return { ...about, plugins: about.plugins.filter(isValid) };
}

async function copyFolder(from: string, to: string, copy: (from: string, to: string) => Promise<void>): Promise<void> {
  mkdirSync(to, { recursive: true, mode: 0o700 });
  const entries = readdirSync(from, { withFileTypes: true });
  const names = new Set(entries.map(({ name }) => name));
  for (const entry of entries) {
    const [source, target] = [join(from, entry.name), join(to, entry.name)];
    if (entry.isDirectory()) await copyFolder(source, target, copy);
    else if (SQLITE_PARTS.test(entry.name) && names.has(entry.name.replace(SQLITE_PARTS, ""))) continue;
    else if (entry.isFile()) await copy(source, target);
  }
}

/** Copying the file of a database that is in use would give a broken one. */
async function copyLive(from: string, to: string): Promise<void> {
  try {
    if (!(await isDatabase(from))) return copyFileSync(from, to);
    const db = new Database(from, { readwrite: true });
    try {
      db.run("PRAGMA busy_timeout = 10000");
      db.run("VACUUM INTO ?", [to]);
    } finally {
      db.close();
    }
  } catch (error) {
    if (!existsSync(from)) return; // A plugin has removed it in the meantime.
    throw new Error(`${from} could not be copied: ${(error as Error).message}`);
  }
}

async function isDatabase(file: string): Promise<boolean> {
  const handle = await open(file);
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(SQLITE_HEADER.length), 0, SQLITE_HEADER.length, 0);
    return buffer.toString("latin1", 0, bytesRead) === SQLITE_HEADER;
  } finally {
    await handle.close();
  }
}

async function otherPlugins(root: string): Promise<{ plugins: Backup["plugins"]; notes: string[] }> {
  const notes: string[] = [];
  const plugins: Backup["plugins"] = [];
  for (const { id, folder } of findPlugins(root, () => {})) {
    if (basename(dirname(folder)) !== "plugins") continue;
    // A plugin without a repository of its own is inside that of MiXion.
    const git = (...args: string[]) => (existsSync(join(folder, ".git")) ? run(["git", ...args], folder).catch(() => "") : "");
    const address = withoutPassword((await git("remote", "get-url", "origin")).trim());
    const commit = (await git("rev-parse", "HEAD")).trim();
    plugins.push({ id, address, commit });
    if (!address) notes.push(`The code of the plugin ${id} is not in the backup. Copy plugins/${id} yourself`);
    else if (await git("status", "--porcelain")) notes.push(`The plugin ${id} has changes that are not in the backup`);
  }
  return { plugins, notes };
}

function withoutPassword(address: string): string {
  return address.replace(/^([a-z+]+:\/\/)[^/@]*@/i, "$1");
}

function isAnswering(port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect({ port, host: "127.0.0.1" });
    const finish = (isOpen: boolean) => {
      socket.destroy();
      done(isOpen);
    };
    socket.setTimeout(1000, () => finish(false));
    socket.once("connect", () => finish(true)).once("error", () => finish(false));
  });
}

function isInside(path: string, folder: string): boolean {
  return `${resolve(path)}${sep}`.startsWith(`${resolve(folder)}${sep}`);
}
