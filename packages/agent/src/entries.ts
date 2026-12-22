// The entries of a session (DESIGN 14.7). Harnesses, Chat and the session manager use this, and it
// also runs in browsers.

import type { Json } from "@mixion/core";

/** Who did something. The node is that of a flow. */
export interface By {
  client?: string;
  user?: string;
  agent?: string;
  node?: string;
}

export interface Contents {
  /** The pictures are names of files in the folder of the session. */
  message: { text: string; pictures?: string[]; by?: By };
  answer: { text: string; thinking?: string; model?: string; isStopped?: boolean };
  toolCall: { tool: string; arguments: Record<string, Json>; title: string };
  toolResult: { toolCall: string; text: string; isError?: boolean };
  approvalRequest: { title: string; text?: string; options?: string[] };
  question: { title: string; text?: string; options?: string[] };
  reply: { request: string; answer: string; by?: By };
  systemPrompt: string;
  /** What came before `firstKept` is not sent to the model any more. */
  summary: { text: string; firstKept: string };
  /** What came after the message is not sent to the model any more. */
  retry: { message: string };
  usage: { input: number; output: number; seconds?: number };
  error: string;
  /** What only one harness type needs, by its name. */
  data: Record<string, Json[]>;
}
/** Exactly one of the fields. */
export type Content = { [K in keyof Contents]: Pick<Contents, K> }[keyof Contents];

export type SessionEntry = {
  id: string;
  time: number;
  /** The id of the message or the retry that began the turn. */
  turn: string;
  /** Some of it was left out, since it was too long to be sent to everybody. */
  isShortened?: boolean;
} & Partial<Contents>;
/** Before the session manager has given it a time. */
export type NewEntry = Omit<SessionEntry, "time">;

/**
 * What is still a part of the session, without what a retry has replaced. The message that was tried
 * again belongs to the new turn.
 */
export function afterRetries<T extends SessionEntry>(entries: readonly T[]): T[] {
  let kept: T[] = [];
  /** What is added to these late, such as by a tool that was stopped, is not a part of the session either. */
  const replaced = new Set<string>();
  for (const entry of entries) {
    const at = entry.retry ? kept.findIndex(({ id }) => id === entry.retry!.message) : -1;
    if (at < 0) {
      // The message can be older than what somebody has read.
      if (!entry.retry && !replaced.has(entry.turn)) kept.push(entry);
      continue;
    }
    for (const { turn } of kept.slice(at)) replaced.add(turn);
    kept = [...kept.slice(0, at), { ...kept[at]!, turn: entry.id }];
  }
  return kept;
}

/** What a harness sends to the model, from the common fields: the latest summary, and what it did not replace. */
export function contextOf(entries: readonly SessionEntry[]): SessionEntry[] {
  const all = afterRetries(entries).filter(({ data }) => !data);
  const at = all.findLastIndex(({ summary }) => summary);
  if (at < 0) return all;
  const first = all.findIndex(({ id }) => id === all[at]!.summary!.firstKept);
  return [all[at]!, ...all.slice(first < 0 ? at + 1 : first).filter(({ summary }) => !summary)];
}

export const isMessage = (entry: SessionEntry): entry is SessionEntry & Pick<Contents, "message"> => entry.message !== undefined;

/** The latest message, whoever sent it. */
export const latestMessage = (entries: readonly SessionEntry[]) => entries.findLast(isMessage) ?? null;

/** What the model has written since the latest message, as the last text that is not empty. */
export function latestAnswer(entries: readonly SessionEntry[]): string {
  const since = entries.slice(entries.findLastIndex(isMessage) + 1);
  return since.findLast(({ answer }) => answer?.text.trim())?.answer?.text ?? "";
}

/** In characters. Longer texts are shortened for browsers, which can ask for the whole. */
const LONGEST_TEXT = 20_000;
/** In characters, for all of an entry. The hub refuses a message above 1 MB. */
const LONGEST_ENTRY = 200_000;

/** An entry as the event `entry` tells about it, or null if it is only for the harness. */
export function forEverybody(entry: SessionEntry): SessionEntry | null {
  if (entry.data) return null;
  let isShortened = false;
  const shorten = (value: Json): Json => {
    if (typeof value === "string") {
      if (value.length <= LONGEST_TEXT) return value;
      isShortened = true;
      return value.slice(0, LONGEST_TEXT);
    }
    if (value === null) return "null"; // The hub refuses null inside a value, since it means "delete".
    if (Array.isArray(value)) return value.map(shorten);
    if (typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shorten(item)]));
  };
  const short = shorten(entry as unknown as Json) as unknown as SessionEntry;
  if (JSON.stringify(short).length > LONGEST_ENTRY) {
    // It has very many small values, as the arguments of a tool can have.
    const { id, time, turn } = entry;
    if (!entry.toolCall) return { id, time, turn, isShortened: true };
    const { tool, title } = short.toolCall!;
    return { id, time, turn, toolCall: { tool, title, arguments: {} }, isShortened: true };
  }
  return isShortened ? { ...short, isShortened } : short;
}
