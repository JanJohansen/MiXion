// The program of a graph: it remembers what is linked to it, and finds out what that was earlier
// (DESIGN 11.8). Whoever has the history answers, such as the Recorder.

import { type Hub, loadHistory, type OwnedIn, type OwnedOut } from "@mixion/sdk";
import { addMark, joinMarks, type Mark, marksOf, type Part, partsOf, thin } from "./kept";

export type SentLine = { name: string; unit: string; order: number; live: boolean; parts: Part[] };
export interface GraphPorts {
  ins: { numbers: OwnedIn<number>; hours: OwnedIn<number> };
  outs: { lines: OwnedOut<Record<string, SentLine>> };
}

interface Source {
  order: number;
  marks: Mark[];
  object: string;
  port: string;
  unit: string;
  /** What was sent of it, until it changes. */
  sent: Omit<SentLine, "name"> | null;
  /** When its history was read, or 0. */
  loadedAt: number;
  /** Counts the times that the history was asked for, so that an old answer is not used. */
  round: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  stop(): void;
}

const HOUR = 3_600_000;
const SEND_MS = 1000;
/** More than a page can show, even if it is wide. */
const MOST = 600;
const MOST_IN_ALL = 4000;
/** Kept in memory, with more than is sent, since it is made smaller again and again. */
const MOST_KEPT = 5000;
const MOST_READ = 100_000;
/** The Recorder, or the owner, can start later than the flow. */
const RETRY_MS = 2000;
const TRIES = 6;
/** A source that comes and goes does not cause a question each time. */
const AGAIN_MS = 60_000;

export function followSources({ ins, outs }: GraphPorts, hub: Hub, retryMs = RETRY_MS): () => void {
  const sources = new Map<string, Source>();
  let isSeen = false;
  let sentAt = 0;
  let sendTimer: ReturnType<typeof setTimeout> | undefined;

  const length = () => (ins.hours.value ?? 24) * HOUR;

  // --- Sources ---

  function add(ref: string): Source {
    const [id = "", path = ""] = ref.split("#");
    const [kind = "", name = ""] = path.split(".");
    const used = new Set([...sources.values()].map(({ order }) => order));
    let order = 0;
    while (used.has(order)) order++;
    const found = hub.discover("*", { id, internal: true });
    const source: Source = {
      ...{ order, marks: [], object: id, port: toWords(name), unit: "", sent: null, loadedAt: 0, round: 0, timer: undefined },
      stop() {
        source.round++;
        clearTimeout(source.timer);
        found.stop();
      },
    };
    const describe = async ({ descriptor }: { descriptor: { name: string; type: string } }) => {
      source.object = descriptor.name;
      changed();
      const type = await hub.describe(descriptor.type).catch(() => null);
      const port = type?.[kind as "ins" | "outs"]?.[name];
      if (port?.label) source.port = port.label;
      if (port && "unit" in port && port.unit) source.unit = port.unit;
      changed();
    };
    found.on("added", (object) => void describe(object)).on("changed", (object) => void describe(object));
    sources.set(ref, source);
    if (isSeen) void load(ref, source);
    return source;
  }

  function update(): void {
    const now = hub.now();
    for (const [ref, { value, stale, isDefault }] of ins.numbers.sources) {
      const known = sources.get(ref);
      const source = known ?? add(ref);
      const wasUnknown = known?.marks.at(-1)?.value === null;
      // Each of them is looked at when one changes, but only that one is sent again.
      if (!addMark(source.marks, { time: now, value: stale || isDefault ? null : value })) continue;
      if (source.marks.length > MOST_KEPT) source.marks = thin(source.marks, now - length(), now, MOST_KEPT / 2);
      source.sent = null;
      // Somebody else may know what it was in the meantime.
      const isBack = wasUnknown && source.marks.at(-1)!.value !== null;
      if (isBack && isSeen && now - source.loadedAt > AGAIN_MS) void load(ref, source);
    }
    for (const [ref, source] of sources) {
      if (ins.numbers.sources.has(ref)) continue;
      source.stop();
      sources.delete(ref);
      changed();
    }
    sendSoon();
  }

  // --- History ---

  async function load(ref: string, source: Source, tries = 0): Promise<void> {
    clearTimeout(source.timer);
    const round = ++source.round;
    const [id = "", port = ""] = ref.split("#");
    const now = hub.now();
    try {
      const isStopped = () => source.round !== round;
      const past = hub.object(id).port(port as `outs.${string}`);
      const { items } = await loadHistory(past, now - length(), now, { most: MOST_READ, isStopped });
      if (isStopped()) return;
      source.marks = joinMarks(marksOf(items), source.marks);
      source.loadedAt = now;
      source.sent = null;
      sendSoon();
    } catch {
      // Nobody has it, or not yet. The line then begins with what is seen here.
      if (source.round !== round || tries >= TRIES) return;
      source.timer = setTimeout(() => void load(ref, source, tries + 1), retryMs * 2 ** tries);
    }
  }

  // --- What pages draw ---

  function changed(): void {
    for (const source of sources.values()) source.sent = null;
    sendSoon();
  }

  function sendSoon(): void {
    if (!isSeen || sendTimer) return;
    sendTimer = setTimeout(send, Math.max(0, sentAt + SEND_MS - Date.now()));
  }

  function send(): void {
    sendTimer = undefined;
    sentAt = Date.now();
    const now = hub.now();
    const most = Math.min(MOST, Math.floor(MOST_IN_ALL / Math.max(1, sources.size)));
    const all = [...sources.values()];
    const lines: Record<string, SentLine> = {};
    for (const [ref, source] of sources) {
      // Only a line that has changed is sent again.
      source.sent ??= {
        unit: source.unit,
        order: source.order,
        live: typeof source.marks.at(-1)?.value === "number",
        parts: partsOf(thin(source.marks, now - length(), now, most), now),
      };
      lines[ref] = { name: nameOf(source, all), ...source.sent };
    }
    outs.lines.set(lines);
  }

  ins.numbers.onUpdate(update);
  ins.hours.onUpdate(() => {
    changed();
    for (const [ref, source] of sources) {
      source.loadedAt = 0;
      if (isSeen) void load(ref, source);
    }
  });
  outs.lines.onDemand(({ active }) => {
    isSeen = active;
    if (!active) return;
    for (const [ref, source] of sources) if (source.loadedAt === 0) void load(ref, source);
    sendSoon();
  });
  update();

  return () => {
    clearTimeout(sendTimer);
    isSeen = false;
    for (const source of sources.values()) source.stop();
  };
}

/** What tells the lines apart: the object, the port, or both. */
export function nameOf(line: { object: string; port: string }, all: readonly { object: string }[]): string {
  const isOnlyObject = all.every(({ object }) => object === line.object);
  if (all.length > 1 && isOnlyObject) return line.port;
  const isAlone = all.filter(({ object }) => object === line.object).length === 1;
  return isAlone ? line.object : `${line.object}, ${line.port}`;
}

/** "onshoreWind" becomes "Onshore wind". */
export function toWords(name: string): string {
  const words = name.replace(/([a-z0-9])([A-Z])/g, (_, before, after) => `${before} ${after.toLowerCase()}`);
  return words.charAt(0).toUpperCase() + words.slice(1);
}
