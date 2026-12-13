// Remembers the values of a persistent object, so that the hub can save them (DESIGN 7.3).

import type { Feed, Receiver } from "./feeds";
import { isStream, type Json, type ResolvedType } from "./types";
import { isEqual } from "./util";

/** By port: { "ins.draft": … }. */
export type StoredValues = Record<string, Json>;

/** The ports whose values are saved. */
export function keptPorts(type: ResolvedType): string[] {
  return (["ins", "outs"] as const).flatMap((kind) =>
    Object.entries(type[kind])
      .filter(([, port]) => !isStream(port) && port.persist !== false)
      .map(([name]) => `${kind}.${name}`),
  );
}

/** Receives from the ports of one object, like any subscriber. */
export class Keeper implements Receiver {
  readonly feeds = new Map<string, Feed>();

  constructor(
    readonly values: StoredValues,
    readonly onChange: () => void,
  ) {}

  onValue({ port, value }: Feed): void {
    // The values are never changed in place, so nothing has to be copied.
    if (Object.hasOwn(this.values, port) && isEqual(this.values[port], value)) return;
    this.values[port] = value;
    this.onChange();
  }

  onStart(): void {}
  onStale(): void {}
  onEvent(): void {}
}
