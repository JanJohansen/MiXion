// Translates between the entries of a session and those of Pi (DESIGN 14.9). Pi keeps nothing itself: a
// turn that Pi has done is saved as Pi made it, and the others are made from the common fields.

import type { SessionEntry as PiEntry } from "@earendil-works/pi-coding-agent";
import { afterRetries, type Picture, type SessionEntry } from "@mixion/agent";

/** The name of the harness type, for what only Pi needs. */
export const PI = "pi.Harness";

type Json = any;
type PictureOf = (name: string) => Picture | null;

const USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };

export interface Read {
  entries: PiEntry[];
  /** The turn of each of Pi's entries, by its id. */
  turns: Map<string, string>;
}

/** Everything before a turn, as Pi would have it. */
export function readForPi(all: readonly SessionEntry[], before: string, pictureOf: PictureOf): Read {
  const byTurn = new Map<string, SessionEntry[]>();
  for (const entry of afterRetries(all)) {
    if (entry.turn === before) continue;
    byTurn.set(entry.turn, [...(byTurn.get(entry.turn) ?? []), entry]);
  }
  const entries: PiEntry[] = [];
  const turns = new Map<string, string>();
  const add = (turn: string, given: Json) => {
    // What it followed can have been replaced by a retry, or belong to another harness type.
    const parentId = given.parentId && turns.has(given.parentId) ? given.parentId : (entries.at(-1)?.id ?? null);
    entries.push({ ...given, parentId });
    turns.set(given.id, turn);
  };
  for (const [turn, items] of byTurn) {
    const own = items.flatMap(({ data }) => data?.[PI] ?? []);
    const found = own.length > 0 ? own.map((entry) => withPictures(entry, pictureOf)) : fromCommon(items, pictureOf);
    for (const entry of found) add(turn, entry);
  }
  return { entries, turns };
}

/** A turn that another harness type has done, or that Pi never got. */
function fromCommon(items: readonly SessionEntry[], pictureOf: PictureOf): Json[] {
  const made: Json[] = [];
  const names = new Map<string, string>();
  const add = ({ id, time }: SessionEntry, message: Json) =>
    made.push({ type: "message", id, parentId: null, timestamp: new Date(time).toISOString(), message: { ...message, timestamp: time } });
  for (const entry of items) {
    const { message, answer, toolCall, toolResult } = entry;
    if (message) {
      const seen = (message.pictures ?? []).map((name): Json => {
        const picture = pictureOf(name);
        return picture ? { type: "image", data: picture.data, mimeType: picture.type } : GONE;
      });
      add(entry, { role: "user", content: [...(message.text ? [{ type: "text", text: message.text }] : []), ...seen] });
    } else if (answer?.text) {
      add(entry, assistant([{ type: "text", text: answer.text }], "stop"));
    } else if (toolCall) {
      names.set(entry.id, toolCall.tool);
      const call = { type: "toolCall", id: entry.id, name: toolCall.tool, arguments: toolCall.arguments };
      const last = made.at(-1)?.message;
      // What the model wrote before it used a tool is a part of the same message.
      if (last?.role === "assistant") Object.assign(last, { content: [...last.content, call], stopReason: "toolUse" });
      else add(entry, assistant([call], "toolUse"));
    } else if (toolResult && names.has(toolResult.toolCall)) {
      const { toolCall: toolCallId, text, isError = false } = toolResult;
      add(entry, { role: "toolResult", toolCallId, toolName: names.get(toolCallId), content: [{ type: "text", text }], isError });
    }
  }
  return made;
}

const assistant = (content: Json[], stopReason: string) => ({
  role: "assistant",
  content,
  api: "openai-completions",
  provider: "mixion",
  model: "other",
  usage: USAGE,
  stopReason,
});

// --- Pictures, which are files in the session ---

const GONE = { type: "text", text: "(A picture that was sent with this is gone)" };

/** Changes each part of the content of an entry, if it has any. */
function eachPart(entry: Json, change: (part: Json) => Json): Json {
  const change1 = (content: Json) => (Array.isArray(content) ? content.map(change) : content);
  if (entry.message?.content) return { ...entry, message: { ...entry.message, content: change1(entry.message.content) } };
  return entry.content ? { ...entry, content: change1(entry.content) } : entry;
}

/** `names` has the names of the pictures of a message, by what is in them. */
export const withNames = (entry: PiEntry, names: ReadonlyMap<string, string>): Json =>
  eachPart(entry, (part) => {
    const picture = part.type === "image" && names.get(part.data);
    if (!picture) return part;
    const { data: _, ...rest } = part;
    return { ...rest, picture };
  });

const withPictures = (entry: Json, pictureOf: PictureOf): Json =>
  eachPart(entry, (part) => {
    if (part.type !== "image" || !part.picture) return part;
    const { picture, ...rest } = part;
    const found = pictureOf(picture);
    return found ? { ...rest, data: found.data } : GONE;
  });
