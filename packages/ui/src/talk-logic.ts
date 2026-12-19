// The parts of talking with an agent that can be tested without a browser.

/** Which answers are read aloud: those to what was spoken, all of them, or none. */
export type ReadAloud = "spoken" | "always" | "never";
/** What a conversation says itself counts before its agent. */
export const readAloudNow = (own: string | null | undefined, ofAgent: string | null | undefined): ReadAloud =>
  own === "always" || own === "never" ? own : ofAgent === "always" || ofAgent === "never" ? ofAgent : "spoken";

/** After this long without a question or an answer, what somebody says begins a new conversation. */
const FRESH_MS = 10 * 60_000;
export interface Last {
  session: string;
  agent: string;
  time: number;
}
/** Whether what is said now belongs to the conversation before. */
export const goesOn = (last: Last | null, agent: string, now: number): boolean =>
  last !== null && last.agent === agent && now - last.time < FRESH_MS;

interface Said {
  role: string;
  text?: string;
}
/** The latest question, whoever asked it. */
export function latestQuestion(messages: Readonly<Record<string, Said>> | null | undefined): { id: string; text: string } | null {
  const [id, said] = Object.entries(messages ?? {}).findLast(([, { role }]) => role === "user") ?? [];
  return id && said ? { id, text: said.text?.trim() ?? "" } : null;
}

/** The answer to the latest question, as far as it has been written. Their names are in the order that they came. */
export function latestAnswer(messages: Readonly<Record<string, Said>> | null | undefined): string {
  const all = Object.values(messages ?? {});
  const answers = all.slice(all.findLastIndex(({ role }) => role === "user") + 1);
  return withoutSigns(answers.findLast(({ role, text }) => role === "assistant" && text?.trim())?.text ?? "");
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
