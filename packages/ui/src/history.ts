// What a graph of the history of a port needs (DESIGN 6.4).

import type { Entry, Json } from "@mixion/core";
import { isGap, type Item, startOf } from "@mixion/sdk";

/** Adds something that has just happened. A value ends a gap that lasted until now. */
export function addItem(items: Item[], entry: Entry): Item[] {
  const latest = items.at(-1);
  if (latest && !isGap(latest) && latest.run === entry.run && latest.seq === entry.seq) return items;
  const kept = latest && isGap(latest) ? [...items.slice(0, -1), { ...latest, to: Math.max(latest.from, entry.time) }] : items;
  return [...kept, entry];
}

// --- Drawing ---

/** Something that was true for a while. */
export interface Span {
  from: number;
  to: number;
  value: number;
}

/** Values hold until the next one, a gap, or the end. */
export function spansOf(items: Item[], from: number, to: number): Span[] {
  const spans: Span[] = [];
  items.forEach((item, index) => {
    if (isGap(item)) return;
    const value = toNumber(item.value);
    const next = items[index + 1];
    const end = Math.min(to, next ? startOf(next) : to);
    const start = Math.max(from, item.time);
    if (value !== null && end >= start && start <= to) spans.push({ from: start, to: end, value });
  });
  return spans;
}

const toNumber = (value: Json) => (typeof value === "number" ? value : typeof value === "boolean" ? Number(value) : null);

export interface Scale {
  x(time: number): number;
  y(value: number): number;
}

/**
 * The lines, as the `d` of an SVG path. Where there is more than one value in the width of a
 * pixel, only the lowest, the highest and the last one are drawn.
 */
export function pathOf(spans: Span[], { x, y }: Scale): string {
  const round = (value: number) => Math.round(value * 10) / 10;
  const parts: string[] = [];
  let end: number | null = null;
  for (let at = 0; at < spans.length; ) {
    const span = spans[at]!;
    const column = Math.floor(x(span.from));
    parts.push(end === span.from ? `V${round(y(span.value))}` : `M${round(x(span.from))} ${round(y(span.value))}`);
    end = span.to;
    let next = at + 1;
    let [low, high] = [span.value, span.value];
    while (next < spans.length && spans[next]!.from === end && Math.floor(x(spans[next]!.from)) === column) {
      const { value, to } = spans[next++]!;
      [low, high, end] = [Math.min(low, value), Math.max(high, value), to];
    }
    if (next > at + 1) parts.push(`V${round(y(low))}V${round(y(high))}V${round(y(spans[next - 1]!.value))}`);
    parts.push(`H${round(x(end))}`);
    at = next;
  }
  return parts.join("");
}

/** Round numbers that cover the values, such as 18, 20 and 22. */
export function valueTicks(low: number, high: number, most = 5): number[] {
  if (!(high > low)) [low, high] = [low - 1, high + 1];
  const rough = (high - low) / (most - 1);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((size) => size >= rough * 0.999)!;
  const first = Math.floor(low / step + 1e-9);
  const last = Math.ceil(high / step - 1e-9);
  // Without this, 0.1 + 0.2 would be shown as 0.30000000000000004.
  return Array.from({ length: last - first + 1 }, (_, index) => Number(((first + index) * step).toPrecision(12)));
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const STEPS = [1, 2, 5, 10, 15, 30].map((count) => count * MINUTE).concat([1, 2, 3, 6, 12].map((count) => count * HOUR));
const DAYS = [1, 2, 7, 14, 30, 60, 90, 180, 365];

/** Whole hours or days in local time, also when the clocks change. */
export function timeTicks(from: number, to: number, most: number): { time: number; text: string }[] {
  const rough = (to - from) / Math.max(1, most);
  const midnight = new Date(from);
  midnight.setHours(0, 0, 0, 0);
  const step = STEPS.find((size) => size >= rough);
  const ticks: { time: number; text: string }[] = [];
  const days = DAYS.find((count) => count * DAY >= rough) ?? DAYS.at(-1)!;
  for (let index = 0; index < 2000; index++) {
    const date = new Date(midnight);
    if (step) date.setMinutes((index * step) / MINUTE);
    else date.setDate(date.getDate() + index * days);
    const time = date.getTime();
    if (time > to) break;
    if (time < from) continue;
    const isDay = !step || (date.getHours() === 0 && date.getMinutes() === 0);
    const text = isDay
      ? date.toLocaleDateString(undefined, { day: "numeric", month: "short" })
      : date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    ticks.push({ time, text });
  }
  return ticks;
}

/** What was true at a time: an entry, a gap, or nothing if it was before the first one. */
export function itemAt(items: Item[], time: number): Item | undefined {
  let [low, high] = [0, items.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (startOf(items[middle]!) <= time) low = middle + 1;
    else high = middle;
  }
  return items[low - 1];
}
