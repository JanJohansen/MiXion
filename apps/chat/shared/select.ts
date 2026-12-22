// Which sessions fit a choice, and which of them are old enough to be removed (DESIGN
// 14.7). Both the session manager and the web app use this.

import type { DefinitionOf, ValueOf } from "@mixion/sdk";

type Manager = DefinitionOf<"SessionManager@1">;
export type SessionInfo = Required<ValueOf<Manager["outs"]["sessions"]["items"]>>;
export type Rule = ValueOf<Manager["ins"]["rules"]["items"]>;
export type Select = NonNullable<Rule["select"]>;

const DAY = 24 * 60 * 60 * 1000;

export function fits(select: Select, session: SessionInfo): boolean {
  const { startedBy, node, agent, model, harnessType } = select;
  return (
    (!startedBy || startedBy === (session.node ? "flow" : "person")) &&
    (!node || node === session.node) &&
    (!agent || agent === session.agent) &&
    (!model || model === session.model || model === session.provider) &&
    (!harnessType || harnessType === session.harnessType)
  );
}

/** Somebody wants to keep it, or is using it now. */
export const isProtected = ({ keep, status }: SessionInfo) => keep || ["loading", "working", "waiting"].includes(status);

/** Recurring sessions come from the same node. */
export const groupOf = ({ node, agent }: SessionInfo) => (node ? `node ${node}` : `agent ${agent}`);

/** The names of those that have not been used for as long as they should be kept. */
export function findOld(
  sessions: Record<string, SessionInfo>,
  { keepDays, rules, now }: { keepDays: number; rules: Record<string, Rule>; now: number },
): string[] {
  const all = Object.entries(sessions);
  const isLast = new Set<string>();
  for (const { select = {}, keepLast = 0 } of Object.values(rules)) {
    const counts = new Map<string, number>();
    const newestFirst = all.filter(([, session]) => fits(select, session)).sort(([, a], [, b]) => b.lastUsed - a.lastUsed);
    for (const [id, session] of newestFirst) {
      const count = (counts.get(groupOf(session)) ?? 0) + 1;
      counts.set(groupOf(session), count);
      if (count <= keepLast) isLast.add(id);
    }
  }
  return all
    .filter(([id, session]) => {
      if (isProtected(session)) return false;
      const { keepDays: own } = session;
      if (own >= 0) return own > 0 && now - session.lastUsed > own * DAY;
      if (isLast.has(id)) return false;
      const fitting = Object.values(rules).filter(({ select = {} }) => fits(select, session));
      const days = fitting.length > 0 ? fitting.map((rule) => rule.keepDays) : [keepDays];
      if (days.includes(0)) return false; // For ever.
      return now - session.lastUsed > Math.max(...days) * DAY;
    })
    .map(([id]) => id);
}

/** For somebody who cleans up by hand. */
export function findFitting(
  sessions: Record<string, SessionInfo>,
  { select, unusedDays, now }: { select: Select; unusedDays: number; now: number },
): string[] {
  return Object.entries(sessions)
    .filter(([, session]) => !isProtected(session) && fits(select, session))
    .filter(([, session]) => unusedDays === 0 || now - session.lastUsed > unusedDays * DAY)
    .map(([id]) => id);
}
