/** Error codes shared by all clients (DESIGN 13.4). */
export type ErrorCode =
  | "type_unknown"
  | "type_conflict"
  | "object_exists"
  | "not_found"
  | "offline"
  | "not_implemented"
  | "invalid_value"
  | "value_too_large"
  | "port_linked"
  | "link_mismatch"
  | "no_common_format"
  | "no_history"
  /** A call output has no link, so there is nothing to call. */
  | "not_linked"
  | "denied"
  | "awaiting_approval"
  | "too_slow"
  | "timeout"
  /** The owner could not do what a call asked for. */
  | "failed";

/** What is wrong, and where: { path: "ins.brightness.max", message: "..." }. */
export interface Problem {
  path: string;
  message: string;
}

export class MixionError extends Error {
  override name = "MixionError";

  constructor(
    readonly code: ErrorCode,
    message: string,
    /** For `type_conflict`: every difference that was found. */
    readonly problems: Problem[] = [],
  ) {
    super([message, ...problems.map(describeProblem)].join("\n  "));
  }
}

export function describeProblem({ path, message }: Problem): string {
  return path ? `${path}: ${message}` : message;
}
