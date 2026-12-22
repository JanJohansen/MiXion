// What kind of thing a type is, which gives it a colour, and an icon if it has none (DESIGN 14.2).

import type { ResolvedType } from "@mixion/core";

export type Kind = "device" | "time" | "logic" | "ai" | "display" | "shared" | "own";

const ICONS: Record<Kind, string> = {
  device: "cpu",
  time: "clock",
  logic: "circuitry",
  ai: "sparkle",
  display: "eye",
  shared: "share-network",
  own: "function",
};

const BY_CATEGORY: Record<string, Kind> = {
  Logic: "logic",
  Values: "logic",
  Events: "logic",
  Time: "time",
  AI: "ai",
  Voice: "ai",
  Display: "display",
  "Shared values": "shared",
  Functions: "own",
  Scripts: "own",
};

/** Nobody offers to make these, or only for some of them. */
const AI = ["ModelProvider@1", "AudioModel@1", "Voice@1", "Voices@1", "Harness@1", "Agent@1", "Session@1", "Instructions@1", "Skill@1", "AgentFiles@1", "McpClient@1", "SessionManager@1"];

/** `category` is that of the offer to make one, if there is such an offer. */
export function kindOf(type: Pick<ResolvedType, "id" | "lineage"> | undefined, category?: string): Kind {
  if (type?.id.startsWith("shared.")) return "shared";
  if (type?.lineage.some((id) => AI.includes(id))) return "ai";
  // A plugin can have a category of its own, and what it offers to make then computes something.
  return category ? (BY_CATEGORY[category] ?? "logic") : "device";
}

export const iconOf = (type: Pick<ResolvedType, "icon"> | undefined, kind: Kind): string => type?.icon ?? ICONS[kind];
