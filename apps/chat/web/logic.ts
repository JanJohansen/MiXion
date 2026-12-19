// The parts of the chat app that can be tested without a browser.

import type { DefinitionOf, ValueOf } from "@mixion/sdk";
import { matchesText } from "@mixion/ui/text";
import type { SessionInfo } from "../shared/select";

type SessionType = DefinitionOf<"Session@1">;
export type Message = ValueOf<SessionType["outs"]["messages"]["items"]>;
export type Messages = Record<string, Message>;
export type Use = ValueOf<SessionType["outs"]["uses"]["items"]>;
export type Request = ValueOf<SessionType["outs"]["requests"]["items"]>;
export type Rules = ValueOf<DefinitionOf<"Agent@1">["ins"]["tools"]>;
export interface Piece {
  message: string;
  part: "text" | "thinking";
  at: number;
  text: string;
}
export interface Model {
  provider: string;
  name?: string;
}

/** What a provider tells about a model. An earlier version tells less. */
export interface ModelInfo {
  name?: string;
  images?: boolean;
  thinking?: readonly string[];
}
/** Without a name, it is the first that the provider has. */
export function aboutModel(models: Record<string, ModelInfo> | null | undefined, name = ""): { canSee: boolean; levels: readonly string[] } {
  const chosen = name || Object.keys(models ?? {})[0] || "";
  const { images = false, thinking = [] } = (models && Object.hasOwn(models, chosen) && models[chosen]) || {};
  return { canSee: images, levels: thinking };
}

const LEVELS: Record<string, string> = { off: "No thinking", on: "Thinking", xhigh: "Very high", max: "The most" };
/** "low" is shown as "Low". */
export const nameOfLevel = (level: string): string => LEVELS[level] ?? level.charAt(0).toUpperCase() + level.slice(1);
/** What is used when nothing has been chosen in the conversation. */
export const usualLevel = (ofAgent: string, levels: readonly string[]): string =>
  ofAgent && levels.includes(ofAgent) ? `As the agent: ${nameOfLevel(ofAgent).toLowerCase()}` : "Usual thinking";

/** Which answers are read aloud: those to what was spoken, all of them, or none. */
export type ReadAloud = "spoken" | "always" | "never";
/** What a conversation says itself counts before its agent. */
export const readAloudNow = (own: string | null | undefined, ofAgent: string | null | undefined): ReadAloud =>
  own === "always" || own === "never" ? own : ofAgent === "always" || ofAgent === "never" ? ofAgent : "spoken";

const PARTS = ["text", "thinking"] as const;

/**
 * What to show when the saved messages arrive. An answer that is being written is saved only now
 * and then, so the pieces that have come since can be ahead of it.
 */
export function mergeSaved(shown: Messages, saved: Messages): Messages {
  return Object.fromEntries(
    Object.entries(saved).map(([id, message]) => {
      const known = Object.hasOwn(shown, id) ? shown[id] : undefined;
      // After a retry, another answer can have the same name.
      const before = known?.time === message.time ? known : undefined;
      const result = { ...message };
      for (const part of PARTS) {
        const [old, now] = [before?.[part] ?? "", message[part] ?? ""];
        if (old.length > now.length && old.startsWith(now)) result[part] = old;
      }
      return [id, result];
    }),
  );
}

/** Adds a piece of an answer. One that is there already, or that comes after a hole, is left out. */
export function addPiece(shown: Messages, { message: id, part, at, text }: Piece): Messages {
  const message = Object.hasOwn(shown, id) ? shown[id] : undefined;
  const before = message?.[part] ?? "";
  if (!message || at > before.length || at + text.length <= before.length) return shown;
  return { ...shown, [id]: { ...message, [part]: before.slice(0, at) + text } };
}

export interface SessionItem {
  id: string;
  session: SessionInfo;
}
export interface SessionGroup {
  /** Empty for a conversation that a person has started. */
  node: string;
  items: SessionItem[];
}

/** The newest first. Those from the same node of a flow are one group, in the place of its newest. */
export function groupSessions(sessions: Record<string, SessionInfo>, search = ""): SessionGroup[] {
  const items = Object.entries(sessions)
    .map(([id, session]) => ({ id, session }))
    .filter(({ session }) => matchesText(search, session.title, session.agentName))
    .sort((a, b) => b.session.lastUsed - a.session.lastUsed);
  const groups: SessionGroup[] = [];
  const byNode = new Map<string, SessionGroup>();
  for (const item of items) {
    const { node } = item.session;
    const group = byNode.get(node);
    if (group) {
      group.items.push(item);
      continue;
    }
    const added = { node, items: [item] };
    groups.push(added);
    if (node) byNode.set(node, added);
  }
  return groups;
}

export interface Provider {
  id: string;
  name: string;
  /** Empty while a model server is not running. */
  models: Record<string, { name: string }>;
}
export interface ModelChoice {
  label: string;
  model: Model;
}

/** For each provider "the first it has", and then each of its models. */
export function modelChoices(providers: Provider[], current: Model | null): ModelChoice[] {
  const choices: ModelChoice[] = providers.flatMap(({ id, name, models }) => [
    { label: `${name}: the first model it has`, model: { provider: id, name: "" } },
    ...Object.entries(models).map(([model, about]) => ({
      label: `${name}: ${about.name || model}`,
      model: { provider: id, name: model },
    })),
  ]);
  if (!current || choices.some(({ model }) => isSameModel(model, current))) return choices;
  const provider = providers.find(({ id }) => id === current.provider)?.name ?? current.provider;
  return [...choices, { label: `${provider}: ${current.name || "the first model it has"}`, model: current }];
}

export const isSameModel = (a: Model, b: Model) => a.provider === b.provider && (a.name ?? "") === (b.name ?? "");

/** What an agent may do with everything in MiXion. "rules" if it has rules of its own, which are not shown here. */
export type Things = "none" | "read" | "ask" | "use" | "rules";
const ALL = "all";
export function thingsOf(rules: Rules): Things {
  const names = Object.keys(rules);
  if (names.length === 0) return "none";
  const { select = {}, access } = rules[ALL] ?? { access: "none" };
  const isForAll = !select.object && !select.type && Object.keys(select.labels ?? {}).length === 0;
  return names.length === 1 && rules[ALL] && isForAll ? access : "rules";
}
export const rulesFor = (things: Exclude<Things, "rules">): Rules => (things === "none" ? {} : { [ALL]: { access: things } });

/** "#/session/plugin-basic/new-1" is the page "session", about an object. */
export function parseAddress(hash: string): { page: string; id: string } {
  try {
    const [, page = "", id = ""] = /^#\/(\w+)(?:\/(.*))?$/.exec(decodeURIComponent(hash)) ?? [];
    return { page, id };
  } catch {
    return { page: "", id: "" };
  }
}
export const addressOf = (page: string, id = "") => `#/${page}${id && `/${encodeURI(id)}`}`;

export function describeAge(time: number, now: number): string {
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`;
  const days = Math.floor(minutes / 60 / 24);
  return days === 1 ? "1 day" : `${days} days`;
}

/** What to paste into a program, so that it can connect as an outside agent. */
export const connectTexts = (url: string, token: string) => ({
  command: `claude mcp add --transport http mixion ${url} --header "Authorization: Bearer ${token}"`,
  json: JSON.stringify(
    { mcpServers: { mixion: { type: "http", url, headers: { Authorization: `Bearer ${token}` } } } },
    null,
    2,
  ),
});
