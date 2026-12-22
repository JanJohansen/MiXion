// The parts of talking with an agent that can be tested without a browser.

import { latestAnswer as answerIn, latestMessage as latest, type SessionEntry } from "@mixion/agent/entries";

/** Which answers are read aloud: those to what was spoken, all of them, or none. */
export type ReadAloud = "spoken" | "always" | "never";
/** What a session says itself counts before its agent. */
export const readAloudNow = (own: string | null | undefined, ofAgent: string | null | undefined): ReadAloud =>
  own === "always" || own === "never" ? own : ofAgent === "always" || ofAgent === "never" ? ofAgent : "spoken";

/** After this long without a message or an answer, what somebody says begins a new session. */
const FRESH_MS = 10 * 60_000;
export interface Last {
  session: string;
  agent: string;
  time: number;
}
/** Whether what is said now belongs to the session before. */
export const goesOn = (last: Last | null, agent: string, now: number): boolean =>
  last !== null && last.agent === agent && now - last.time < FRESH_MS;

/** The latest message, whoever sent it. */
export function latestMessage(entries: readonly SessionEntry[]): { id: string; text: string } | null {
  const { id, message } = latest(entries) ?? {};
  return id && message ? { id, text: message.text.trim() } : null;
}

/** The answer to the latest message, as far as it has been written. */
export function latestAnswer(entries: readonly SessionEntry[], writing: { text: string } | null = null): string {
  return withoutSigns(writing?.text.trim() ? writing.text : answerIn(entries));
}

/** Markdown as it would be said: without the signs for headings, bold text and code. */
const withoutSigns = (text: string): string =>
  text
    .replace(/^```.*$/gm, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\[([^\]]+)\]\([^)\s]*\)/g, "$1")
    .trim();

interface Asked {
  options?: readonly string[];
  code?: object;
}
/** The answers that can be buttons anywhere. Code must be read first, which Chat is made for. */
export const answersTo = ({ options = [], code = {} }: Asked): readonly string[] => (Object.keys(code).length > 0 ? [] : options);

/** The agent that the button talks with: the chosen one, or the first. Empty for the flows that listen. */
export const partnerOf = (chosen: string | null, agents: readonly string[]): string => chosen ?? agents[0] ?? "";
