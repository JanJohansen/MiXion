// The parts of showing a session that can be tested without a browser (DESIGN 14.7).

import type { By, SessionEntry } from "@mixion/agent/entries";

/** An answer that is being written. It is not in the session yet. */
export interface Partial {
  /** The id that the entry will get. */
  id: string;
  turn: string;
  text: string;
  thinking: string;
}
export interface Part {
  id: string;
  turn: string;
  part: "text" | "thinking";
  at: number;
  text: string;
}
const PARTS = ["text", "thinking"] as const;

/**
 * What to show when the saved answer arrives. It is saved only now and then, so the parts that have
 * come since can be ahead of it. When it is complete, it is shown until the session has it.
 */
export function mergeSaved(shown: Partial | null, saved: { id?: string; turn?: string; text?: string; thinking?: string } | null): Partial | null {
  if (!saved?.id) return shown;
  const result = { id: saved.id, turn: saved.turn ?? "", text: saved.text ?? "", thinking: saved.thinking ?? "" };
  if (shown?.id !== saved.id) return result;
  for (const part of PARTS) {
    if (shown[part].length > result[part].length && shown[part].startsWith(result[part])) result[part] = shown[part];
  }
  return result;
}

/** Adds a part of an answer. One that is there already, or that comes after a hole, is left out. */
export function addPart(shown: Partial | null, { id, turn, part, at, text }: Part): Partial | null {
  const now = shown?.id === id ? shown : { id, turn, text: "", thinking: "" };
  const before = now[part];
  if (at > before.length || at + text.length <= before.length) return shown;
  return { ...now, [part]: before.slice(0, at) + text };
}

/** Something that is shown in a session. */
export type Item =
  | { kind: "message"; id: string; time: number; text: string; pictures: readonly string[]; by: By }
  | { kind: "answer"; id: string; time: number; text: string; thinking: string; isStopped: boolean; isWriting: boolean; isShortened: boolean }
  | { kind: "toolCall"; id: string; title: string; status: "running" | "done" | "error"; input: string; output: string; isShortened: boolean }
  | { kind: "request"; id: string; title: string; text: string; answer: string | null; by: By }
  /** A longer text that is closed until somebody wants to read it. */
  | { kind: "text"; id: string; title: string; text: string; isShortened: boolean }
  | { kind: "error"; id: string; text: string }
  /** An entry from a newer version, of which only the name of the field is known. */
  | { kind: "unknown"; id: string; name: string };

const KNOWN = new Set(["id", "time", "turn", "isShortened", "message", "answer", "toolCall", "toolResult", "approvalRequest", "question", "reply", "systemPrompt", "summary", "retry", "usage", "error", "data"]);

/** `waiting` has the requests that somebody can answer now, which are shown in another way. */
export function itemsOf(entries: readonly SessionEntry[], writing: Partial | null, waiting: ReadonlySet<string> = new Set()): Item[] {
  const results = new Map(entries.flatMap((entry) => (entry.toolResult ? [[entry.toolResult.toolCall, entry] as const] : [])));
  const replies = new Map(entries.flatMap(({ reply }) => (reply ? [[reply.request, reply] as const] : [])));
  const items = entries.flatMap((entry): Item[] => {
    const { id, time, message, answer, toolCall, systemPrompt, summary, error, isShortened = false } = entry;
    if (message) return [{ kind: "message", id, time, text: message.text, pictures: message.pictures ?? [], by: message.by ?? {} }];
    if (answer) {
      const { text, thinking = "", isStopped = false } = answer;
      return [{ kind: "answer", id, time, text, thinking, isStopped, isWriting: false, isShortened }];
    }
    if (toolCall) {
      const result = results.get(id);
      const status = result ? (result.toolResult!.isError ? "error" : "done") : "running";
      const input = Object.keys(toolCall.arguments ?? {}).length > 0 ? JSON.stringify(toolCall.arguments, null, 2) : "";
      return [{ kind: "toolCall", id, title: toolCall.title, status, input, output: result?.toolResult?.text ?? "", isShortened: isShortened || (result?.isShortened ?? false) }];
    }
    const request = entry.approvalRequest ?? entry.question;
    if (request) {
      if (waiting.has(id)) return [];
      const reply = replies.get(id);
      return [{ kind: "request", id, title: request.title, text: request.text ?? "", answer: reply?.answer ?? null, by: reply?.by ?? {} }];
    }
    if (systemPrompt !== undefined) return [{ kind: "text", id, title: "System prompt", text: systemPrompt, isShortened }];
    if (summary) return [{ kind: "text", id, title: "The model now gets a summary of what came before", text: summary.text, isShortened }];
    if (error !== undefined) return [{ kind: "error", id, text: error }];
    const name = Object.keys(entry).find((key) => !KNOWN.has(key));
    return name ? [{ kind: "unknown", id, name }] : [];
  });
  if (writing) items.push({ kind: "answer", ...writing, time: 0, isStopped: false, isWriting: true, isShortened: false });
  return items;
}
