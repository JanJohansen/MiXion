// The rules of the Recorder (DESIGN 6.5). The Recorder and the editors must agree on what they
// select. This file has nothing from Vue, since the Recorder itself uses it too.

import { type Descriptor, isStream, matchesPattern, type PortType } from "@mixion/core";

/** Where the Recorder is found. */
export const RECORDER_TYPE = "Recorder@1";

export interface Rule {
  select: { port: string; object: string; type: string; labels: Record<string, string> };
  /** In seconds. */
  minInterval: number;
  keepDays: number;
}
export type Rules = Record<string, Rule>;

/** Of the streams, only records can be recorded. */
export const isRecordable = (type: PortType): boolean => type.type === "records" || !isStream(type);

/** It happens, and does not last until the next one. */
export const isMoment = (port: string, type: PortType | undefined): boolean =>
  port.startsWith("events.") || type?.type === "records";

/** What is left out in `ins.rules` has the defaults from the type. */
export function readRules(value: unknown): Rules {
  type Given = { select: Partial<Rule["select"]>; minInterval?: number | null; keepDays?: number | null };
  return Object.fromEntries(
    Object.entries((value ?? {}) as Record<string, Given>).map(([name, { select, minInterval, keepDays }]) => {
      const { port = "", object, type, labels } = select;
      return [
        name,
        {
          select: { port, object: object ?? "", type: type ?? "", labels: labels ?? {} },
          minInterval: minInterval ?? 0,
          keepDays: keepDays ?? 30,
        },
      ];
    }),
  );
}

/** True if the rule is about this object. It may still lack the port. */
export function selects({ select }: Rule, object: Pick<Descriptor, "id" | "lineage" | "labels" | "internal">): boolean {
  if (select.object) return select.object === object.id;
  // The nodes in flows are only recorded if somebody asks for them one by one.
  if (!select.type || object.internal) return false;
  return (
    object.lineage.some((type) => matchesPattern(select.type, type)) &&
    Object.entries(select.labels).every(([name, value]) => object.labels[name] === value)
  );
}

/** The names of the rules that select a port, and what they give together. */
export function rulesFor(rules: Rules, object: Parameters<typeof selects>[1], port: string) {
  const names = Object.keys(rules).filter((name) => rules[name]!.select.port === port && selects(rules[name]!, object));
  if (names.length === 0) return null;
  const found = names.map((name) => rules[name]!);
  return {
    names,
    minInterval: Math.min(...found.map(({ minInterval }) => minInterval)),
    keepDays: Math.max(...found.map(({ keepDays }) => keepDays)),
  };
}
