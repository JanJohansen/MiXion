// Follows one port, and decides when there is a gap in its history.
//
// A value is true until the next one. If this program was away, and then gets the value that it
// already has, nothing has happened in between, and there is no gap. It is different if the port
// was away: then nobody knows.

import type { Hub, Json, RemoteObject, ValueInfo } from "@mixion/sdk";
import type { HistoryStore, RecordedPort } from "./store";

/** A clock that is a little fast must not make entries from the future. */
const MAX_AHEAD_MS = 1000;
/** Before it tries again, when more records came than this program could receive. */
const TOO_SLOW_MS = 1000;

export interface TrackOptions {
  keepDays: number;
  /** In seconds. Only for values. */
  minInterval: number;
}

export class Track {
  readonly row: RecordedPort;
  readonly isEvent: boolean;
  #options: TrackOptions;
  #stop: (() => void) | null = null;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #latest: ReturnType<HistoryStore["latest"]>;
  #period: ReturnType<HistoryStore["latestPeriod"]>;
  /** When the latest gap ended, if there has been one since this program started. */
  #startedAt = 0;

  constructor(
    readonly hub: Hub,
    readonly store: HistoryStore,
    readonly object: RemoteObject,
    readonly name: string,
    /** The port is a stream of records, which happen like events. */
    readonly isRecords: boolean,
    options: TrackOptions,
  ) {
    this.#options = options;
    this.isEvent = isRecords || name.startsWith("events.");
    this.row = store.keep(object.id, name, options.keepDays);
    this.#latest = store.latest(this.row);
    this.#period = store.latestPeriod(this.row);
    this.#subscribe();
  }

  change(options: TrackOptions): void {
    const { keepDays, minInterval } = this.#options;
    this.#options = options;
    if (options.keepDays !== keepDays) this.store.keep(this.row.object, this.row.port, options.keepDays);
    if (options.minInterval === minInterval || this.isEvent) return;
    const stop = this.#stop;
    this.#subscribe(); // Before the other one stops, so that the owner does not have to.
    stop?.();
  }

  /** The port is not there any more (`wasLost`), or this program has no connection. */
  pause(wasLost: boolean): void {
    if (!this.#period || this.#period.end !== null) return;
    this.#period = { end: Math.max(this.store.now(), this.#latest?.time ?? 0), wasLost };
    this.store.changePeriod(this.row, this.#period);
  }

  stop(): void {
    clearTimeout(this.#retry);
    this.#stop?.();
    this.#stop = null;
    this.pause(false);
  }

  #subscribe(): void {
    const { minInterval } = this.#options;
    if (this.isRecords) {
      this.#stop = this.object.port(this.name as `outs.${string}`).listen(
        (data: Json, info) => {
          if (this.#period?.end !== null) this.#start(this.#timeOf(info));
          this.#write(data, info, this.#timeOf(info));
        },
        {
          onOpen: (run, seq) => this.#onEventsStart(run, seq),
          onClose: (code) => {
            this.pause(this.hub.status === "online");
            if (code === "too_slow") this.#retry = setTimeout(() => this.#subscribe(), TOO_SLOW_MS);
          },
        },
      );
      return;
    }
    if (this.isEvent) {
      this.#stop = this.object
        .port(this.name as `events.${string}`)
        .subscribe((data: Json, info) => this.#write(data, info, this.#timeOf(info)), {
          onStart: (run, seq) => this.#onEventsStart(run, seq),
        });
      return;
    }
    this.#stop = this.object
      .port(this.name as `outs.${string}`)
      .subscribe((value: Json, info) => this.#onValue(value, info), {
        ...(minInterval > 0 && { maxHz: 1 / minInterval }),
      });
  }

  #onValue(value: Json, info: ValueInfo): void {
    if (info.seq === 0) return; // Nothing has been set yet.
    // Without a connection, the value is stale too, but then the port has not gone away.
    if (info.stale) return this.pause(this.hub.status === "online");
    const isKnown = info.run === this.#latest?.run && info.seq === this.#latest.seq;
    const isOpen = this.#period?.end === null;
    if (isKnown && isOpen) return;
    if (isKnown && this.#period && !this.#period.wasLost) return this.#resume();
    // The same value after a gap is written again, so that it is known when it was back.
    const time = isKnown ? this.store.now() : this.#timeOf(info);
    if (!isOpen) this.#start(time);
    this.#write(value, info, time);
  }

  #onEventsStart(run: string, seq: number): void {
    if (this.#period?.end === null) return;
    // The numbers tell that there were no events in between.
    if (this.#period && this.#latest?.run === run && this.#latest.seq === seq) this.#resume();
    else this.#start(this.store.now());
  }

  #write(value: Json, { run, seq }: { run: string; seq: number }, time: number): void {
    this.#latest = { run, seq, time };
    this.store.add(this.row, { run, seq, time, value });
  }

  /**
   * Entries are in the order in which they came, also if somebody changes a clock. The first one can
   * have been made a moment before this program knew that it receives, and still comes after the gap.
   */
  #timeOf({ time }: { time: number }): number {
    const earliest = Math.max(this.#latest?.time ?? 0, this.#startedAt);
    return Math.max(Math.min(Math.round(time), this.store.now() + MAX_AHEAD_MS), earliest);
  }

  #start(time: number): void {
    if (this.#period?.end && time <= this.#period.end) return this.#resume();
    this.#period = { end: null, wasLost: false };
    this.#startedAt = time;
    this.store.startPeriod(this.row, time);
  }

  #resume(): void {
    this.#period = { end: null, wasLost: false };
    this.store.changePeriod(this.row, this.#period);
  }
}
