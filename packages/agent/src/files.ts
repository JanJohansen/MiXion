// Shows files with instructions and skills as objects (DESIGN 14.7). The files are what counts: they
// can also be changed in an editor, or by an agent.

import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { MixionError } from "@mixion/core";
import type { CallCause, DefinitionOf, Hub, OwnedObject } from "@mixion/sdk";

type Kind = "instructions" | "skill";
type FileObject = OwnedObject<DefinitionOf<"Instructions@1">>;
type SkillObject = OwnedObject<DefinitionOf<"Skill@1">>;

/** In characters. The hub refuses values above 1 MB. */
const LARGEST = 300_000;
/** Editors may remove a file for a moment while they save it, and the links to its object must survive that. */
const LOOKS_BEFORE_GONE = 3;
/** Names that Windows keeps for itself. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

export interface FilesOptions {
  /** It can have the folders `instructions` and `skills`. */
  folder: string;
  /** Where files go when they are removed. */
  trash: string;
  /** Whether they can be changed in MiXion. */
  canEdit: boolean;
  /** Begins the keys of the objects, if the same program shares several folders. */
  prefix?: string;
  kinds?: readonly Kind[];
  everyMs?: number;
}

interface Entry {
  key: string;
  kind: Kind;
  name: string;
  /** The file with the text. */
  file: string;
}

interface Shared extends Entry {
  object: FileObject;
  /** When the file was changed, and its size. */
  state: string;
  /** How many times in a row it has not been there. */
  missed: number;
}

export async function shareFiles(hub: Hub, options: FilesOptions): Promise<SharedFiles> {
  const files = new SharedFiles(hub, options);
  await files.look();
  return files;
}

export class SharedFiles {
  readonly #shared = new Map<string, Shared>();
  readonly #timer: ReturnType<typeof setInterval>;
  #looking: Promise<void> = Promise.resolve();
  #isStopped = false;
  /** Files that people have been told about. */
  readonly #refused = new Set<string>();

  constructor(
    readonly hub: Hub,
    readonly options: FilesOptions,
  ) {
    let isBusy = false;
    this.#timer = setInterval(async () => {
      if (isBusy) return;
      isBusy = true;
      await this.look().catch((error: Error) => hub.onWarning(`${options.folder} could not be read: ${error.message}`));
      isBusy = false;
    }, options.everyMs ?? 1000);
  }

  stop(): void {
    this.#isStopped = true;
    clearInterval(this.#timer);
  }

  /** Makes the objects fit the files. One at a time, so that nothing is shared twice. */
  look(): Promise<void> {
    const looking = this.#looking.then(() => this.#look());
    this.#looking = looking.catch(() => {});
    return looking;
  }

  /** Makes a file, and returns the id of its object. */
  async create(kind: Kind, name: string, text: string): Promise<string> {
    const { folder } = this.options;
    const called = kind === "skill" ? skillName(name) : fileName(name);
    if (!called || RESERVED.test(called)) throw new MixionError("invalid_value", "It needs another name, with letters or digits");
    const entry = this.#entry(kind, called);
    if (existsSync(kind === "skill" ? dirname(entry.file) : entry.file)) {
      throw new MixionError("object_exists", `There is already one with the name ${called}`);
    }
    requireSize(text);
    mkdirSync(join(folder, kind === "skill" ? "skills" : "instructions"), { recursive: true });
    write(entry.file, text);
    await this.look();
    const made = this.#shared.get(entry.key);
    if (!made) throw new MixionError("failed", `${entry.file} was made, but cannot be read`);
    return made.object.id;
  }

  #entry(kind: Kind, name: string): Entry {
    const { folder, prefix = "" } = this.options;
    const file = kind === "skill" ? join(folder, "skills", name, "SKILL.md") : join(folder, "instructions", `${name}.md`);
    return { key: `${prefix}${kind}-${encodeURIComponent(name)}`, kind, name, file };
  }

  #found(): Entry[] {
    const { folder, kinds = ["instructions", "skill"] } = this.options;
    return kinds.flatMap((kind) => {
      if (kind === "skill") {
        return namesIn(join(folder, "skills"))
          .map((name) => this.#entry(kind, name))
          .filter(({ file }) => existsSync(file));
      }
      return namesIn(join(folder, "instructions"))
        .filter((name) => /\.md$/i.test(name))
        .map((name) => ({ ...this.#entry(kind, name.replace(/\.md$/i, "")), file: join(folder, "instructions", name) }));
    });
  }

  async #look(): Promise<void> {
    if (this.#isStopped) return;
    // A disk that is away for now has not lost its files.
    if (!existsSync(this.options.folder)) return;
    const found = new Map(this.#found().map((entry) => [entry.key, entry]));
    for (const entry of found.values()) await this.#show(entry);
    for (const [key, shared] of this.#shared) {
      if (found.has(key)) shared.missed = 0;
      else if (++shared.missed >= LOOKS_BEFORE_GONE) await this.#forget(shared);
    }
  }

  async #show(entry: Entry): Promise<void> {
    const { key, kind, name, file } = entry;
    const about = statSync(file, { throwIfNoEntry: false });
    if (!about?.isFile()) return;
    const state = `${about.mtimeMs} ${about.size}`;
    const shared = this.#shared.get(key);
    if (shared?.state === state) return;
    const text = readFileSync(file, "utf8").replace(/^﻿/, "");
    if (text.length > LARGEST) {
      if (!this.#refused.has(file)) this.hub.onWarning(`${file} is too large to be shown`);
      this.#refused.add(file);
      return;
    }
    const outs = { text, version: versionOf(text), file, canEdit: this.options.canEdit };
    const all = kind === "skill" ? { ...outs, folder: dirname(file), ...aboutSkill(text) } : outs;
    if (shared) {
      for (const [port, value] of Object.entries(all)) (shared.object.outs as Record<string, any>)[port].set(value);
      shared.state = state;
      return;
    }
    const object = (kind === "skill"
      ? await this.hub.share("Skill@1", { key, name, outs: all as never })
      : await this.hub.share("Instructions@1", { key, name, outs })) as FileObject | SkillObject;
    const added = { ...entry, object: object as FileObject, state, missed: 0 };
    this.#shared.set(key, added);
    object.calls.save.handle((args, caller) => this.#save(added, args, caller));
    object.calls.remove.handle((_, caller) => this.#remove(added, caller));
  }

  async #save({ kind, file }: Shared, { text, version = "" }: { text: string; version?: string }, caller: CallCause) {
    this.#requireRight(kind, caller);
    requireSize(text);
    const now = existsSync(file) ? versionOf(readFileSync(file, "utf8").replace(/^﻿/, "")) : "";
    if (version && version !== now) {
      throw new MixionError("denied", "Somebody has changed it since you opened it. Open it again to see what it has now");
    }
    write(file, text);
    await this.look();
  }

  async #remove(shared: Shared, caller: CallCause): Promise<void> {
    const { kind, file } = shared;
    this.#requireRight(kind, caller);
    const from = kind === "skill" ? dirname(file) : file;
    const { trash } = this.options;
    mkdirSync(trash, { recursive: true });
    const time = new Date().toISOString().replace(/[:.]/g, "-");
    moveTo(from, join(trash, `${time} ${basename(from)}`));
    await this.look();
    await this.#forget(shared);
  }

  async #forget(shared: Shared): Promise<void> {
    if (this.#shared.get(shared.key) !== shared) return;
    this.#shared.delete(shared.key);
    await shared.object.remove();
  }

  /** A skill can have programs, and an agent does what it says. */
  #requireRight(kind: Kind, { may }: CallCause): void {
    if (!this.options.canEdit) throw new MixionError("denied", "The files in this folder can only be read");
    if (kind === "skill") requireCode(may);
  }
}

export function requireCode(may: readonly string[]): void {
  if (!may.includes("code")) throw new MixionError("denied", "Changing a skill needs the permission `code`");
}

/** A skill as it is in its file. */
export const skillText = (name: string, description: string, text: string) =>
  `---\nname: ${skillName(name)}\ndescription: ${JSON.stringify(description.trim())}\n---\n\n${text.trim()}\n`;

/** When it should be used, which agents must know before they read the rest. */
export function aboutSkill(text: string): { description: string; error: string } {
  const [, head] = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text) ?? [];
  if (head === undefined) return { description: "", error: "It must begin with its name and description, between two lines with ---" };
  try {
    const { description } = (Bun.YAML.parse(head) ?? {}) as { description?: unknown };
    if (typeof description === "string" && description.trim()) return { description: description.trim(), error: "" };
    return { description: "", error: "It has no description, so agents cannot know when to use it" };
  } catch (error) {
    return { description: "", error: `What is between the lines with --- cannot be read: ${(error as Error).message}` };
  }
}

/** The format allows only these letters. */
export const skillName = (name: string) =>
  name
    .toLowerCase()
    .replaceAll("æ", "ae")
    .replaceAll("ø", "oe")
    .replaceAll("å", "aa")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 64)
    .replace(/^-+|-+$/g, "");

const fileName = (name: string) => name.replace(/[^\p{L}\p{M}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100).trim();

const versionOf = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);

function requireSize(text: string): void {
  if (text.length > LARGEST) throw new MixionError("value_too_large", `The text can have at most ${LARGEST} characters`);
}

function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder).filter((name) => !name.startsWith("."));
  } catch {
    return []; // It need not be there.
  }
}

/** A power cut must not leave half a file. */
function write(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const waiting = `${file}.new`;
  writeFileSync(waiting, text);
  renameSync(waiting, file);
}

function moveTo(from: string, to: string): void {
  try {
    renameSync(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    cpSync(from, to, { recursive: true }); // It is on another disk.
    rmSync(from, { recursive: true });
  }
}
