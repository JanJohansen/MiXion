// The parts of the chat app that can be tested without a browser.

import type { By } from "@mixion/agent/entries";
import type { DefinitionOf, ValueOf } from "@mixion/sdk";
import { matchesText } from "@mixion/ui/text";
import type { SessionInfo } from "../shared/select";

export type Request = ValueOf<DefinitionOf<"Harness@1">["outs"]["requests"]["items"]>;
export type Rules = ValueOf<DefinitionOf<"Agent@1">["ins"]["accessRules"]>;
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
/** What is used when nothing has been chosen in the session. */
export const usualLevel = (ofAgent: string, levels: readonly string[]): string =>
  ofAgent && levels.includes(ofAgent) ? `As the agent: ${nameOfLevel(ofAgent).toLowerCase()}` : "Usual thinking";

/** How long a session is kept, as one choice: as the session manager decides, always, or a number of days. */
export const keepChoiceOf = (keep: boolean, keepDays: number | null | undefined): string =>
  keep || keepDays === 0 ? "always" : keepDays ? String(keepDays) : "usual";
export const KEEP_DAYS = [1, 7, 30, 90, 365];
export function keepFrom(choice: string): { keep: boolean; keepDays: number | null } {
  return { keep: choice === "always", keepDays: Number(choice) || null };
}

/** Who sent a message or replied. Empty for this browser. */
export function nameOfSender({ client = "", user, agent, node }: By, own: string, nameOf: (id: string) => string): string {
  if (node) return nameOf(node);
  if (agent) return nameOf(agent);
  return client === own ? "" : user || client;
}

export interface SessionItem {
  id: string;
  session: SessionInfo;
}
export interface SessionGroup {
  /** Empty for a session that a person has started. */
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
  /** Empty while a model provider is not running. */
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
export type AccessChoice = "none" | "read" | "ask" | "use" | "rules";
const ALL = "all";
export function accessOf(rules: Rules): AccessChoice {
  const names = Object.keys(rules);
  if (names.length === 0) return "none";
  const { select = {}, access } = rules[ALL] ?? { access: "none" };
  const isForAll = !select.object && !select.type && Object.keys(select.labels ?? {}).length === 0;
  return names.length === 1 && rules[ALL] && isForAll ? access : "rules";
}
export const rulesFor = (access: Exclude<AccessChoice, "rules">): Rules => (access === "none" ? {} : { [ALL]: { access } });

/** "#/session/plugin-chat/session-1" is the page "session", about an object. */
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

/** What to paste into a program, so that it can connect as an MCP client. */
export const connectTexts = (url: string, token: string) => ({
  command: `claude mcp add --transport http mixion ${url} --header "Authorization: Bearer ${token}"`,
  json: JSON.stringify(
    { mcpServers: { mixion: { type: "http", url, headers: { Authorization: `Bearer ${token}` } } } },
    null,
    2,
  ),
});
