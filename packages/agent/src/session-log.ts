// The session that a harness works with (DESIGN 14.7). The harness reads the file of the session once,
// and adds entries through the session manager, which writes them to the file.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MixionError } from "@mixion/core";
import type { DefinitionOf, Discovery, Hub, RemoteObject } from "@mixion/sdk";
import type { Content, NewEntry, SessionEntry } from "./entries";
import { Pictures } from "./pictures";

type Manager = RemoteObject<DefinitionOf<"SessionManager@1">>;

/** In characters. A call can have 1 MB, and a character can take up to 6 bytes there. */
const LONGEST_PART = 150_000;
/** How long it waits before it tries again, while the session manager is away. */
const RETRY_MS = 1000;

/** Not the ones that mean "try again later". */
const isRefused = (error: unknown) =>
  error instanceof MixionError && ["denied", "not_found", "invalid_value", "value_too_large", "not_implemented"].includes(error.code);

export const newId = (): string => crypto.randomUUID().replaceAll("-", "").slice(0, 16);

/** Finds the session manager, of which there is one. */
export class Sessions {
  readonly #found: Discovery<DefinitionOf<"SessionManager@1">>;

  constructor(
    readonly hub: Hub,
    readonly retryMs = RETRY_MS,
  ) {
    this.#found = hub.discover("SessionManager@1");
  }

  async #manager(): Promise<Manager> {
    await this.#found.ready;
    const manager = this.#found.objects.find(({ descriptor }) => descriptor.online);
    if (!manager) throw new MixionError("offline", "The program of the app Chat is not running, and it has the sessions");
    return manager;
  }

  /** Does something with the session manager, for as long as it takes, unless it is refused. */
  async persist<T>(action: (manager: Manager) => Promise<T>, signal: AbortSignal, onWait?: (error: Error) => void): Promise<T> {
    for (;;) {
      signal.throwIfAborted();
      try {
        return await action(await this.#manager());
      } catch (error) {
        if (isRefused(error) || signal.aborted) throw error;
        onWait?.(error as Error);
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, this.retryMs);
          signal.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
        });
      }
    }
  }

  /** Takes a session for a harness, or a new one. */
  async claim(harness: string, session: string, agent: string, signal: AbortSignal, onWait?: (error: Error) => void): Promise<SessionLog> {
    const { session: id, folder } = await this.persist(({ calls }) => calls.claim({ harness, session, agent }), signal, onWait);
    return new SessionLog(this, harness, id, folder);
  }
}

export class SessionLog {
  /** Everything in the file, also what other harness types have added. */
  readonly entries: SessionEntry[];
  readonly #pictures: Pictures;
  readonly #waiting: NewEntry[] = [];
  readonly #closing = new AbortController();
  #sending: Promise<void> | null = null;
  #problem: Error | null = null;

  constructor(
    readonly sessions: Sessions,
    readonly harness: string,
    readonly id: string,
    readonly folder: string,
  ) {
    this.entries = readEntries(join(folder, "entries.jsonl"));
    this.#pictures = new Pictures(join(folder, "pictures"));
  }

  /** It is there for this harness at once, and in the file a moment later. Returns its id. */
  add(turn: string, content: Content, id = newId()): string {
    const entry = { id, turn: turn || id, ...content };
    this.entries.push({ ...entry, time: this.sessions.hub.now() } as SessionEntry);
    this.#waiting.push(entry);
    this.#sending ??= this.#send().finally(() => (this.#sending = null));
    return id;
  }

  /** Returns when everything is in the file. It fails if the session is not this harness's any more. */
  async saved(): Promise<void> {
    while (this.#sending) await this.#sending;
    if (this.#problem) throw this.#problem;
  }

  async savePictures(pictures: readonly { data: string }[]): Promise<string[]> {
    if (pictures.length === 0) return [];
    const { harness, sessions } = this;
    const { names } = await sessions.persist(({ calls }) => calls.savePictures({ harness, pictures: [...pictures] }), this.#closing.signal);
    return [...names];
  }

  picture = (name: string) => this.#pictures.read(name);

  close(): void {
    this.#closing.abort();
  }

  async #send(): Promise<void> {
    // What is added at the same time is sent together.
    await Promise.resolve();
    while (this.#waiting.length > 0 && !this.#problem) {
      const entries = [...this.#waiting];
      const text = JSON.stringify(entries);
      try {
        // If the session manager is restarted in the middle, all parts are sent again.
        await this.sessions.persist(async ({ calls }) => {
          for (let at = 0; at < text.length; at += LONGEST_PART) {
            const part = text.slice(at, at + LONGEST_PART);
            await calls.append({ harness: this.harness, session: this.id, part, at, isLast: at + LONGEST_PART >= text.length });
          }
        }, this.#closing.signal);
        this.#waiting.splice(0, entries.length);
      } catch (error) {
        this.#problem = error as Error;
      }
    }
  }
}

/** A line that somebody has changed, so that it is no entry any more, is left out. */
function readEntries(file: string): SessionEntry[] {
  let bytes: Buffer;
  try {
    bytes = readFileSync(file);
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return [];
    throw error;
  }
  const entries: SessionEntry[] = [];
  // A long log is not made into one text, since that has a limit.
  for (let begin = 0; begin < bytes.length; ) {
    const end = bytes.indexOf(10, begin);
    const line = bytes.toString("utf8", begin, end < 0 ? bytes.length : end);
    begin = end < 0 ? bytes.length : end + 1;
    try {
      const entry = JSON.parse(line);
      if (entry?.id && entry.turn) entries.push(entry);
    } catch {
      // The session manager leaves it out too.
    }
  }
  return entries;
}
