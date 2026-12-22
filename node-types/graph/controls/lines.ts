// What a graph draws, without the drawing, so that it can be tested without a browser.

import { bisector, extent } from "d3-array";
import type { SentLine } from "../follow";
import type { Point } from "../kept";

export interface Place {
  /** A time, or the place in a list without times. */
  at: number;
  /** Null where a hole in the line begins. */
  value: number | null;
}
export interface Line {
  name: string;
  unit: string;
  /** Which colour it has. It is the same when others are added or removed. */
  order: number;
  /** Oldest first. */
  points: Place[];
  isTime: boolean;
}
export interface Shown {
  lines: Record<string, SentLine>;
  hours: number;
  points: Point[];
  values: number[];
}

export function linesOf({ lines, hours, points, values }: Shown, now: number): Line[] {
  const found: Line[] = Object.values(lines)
    .sort((a, b) => a.order - b.order)
    .map(({ name, unit, order, ...line }) => ({ name, unit, order, points: placesOf(line, now - hours * 3_600_000, now), isTime: true }));
  const plain = { name: "", unit: "", isTime: true, order: 0 };
  while (found.some(({ order }) => order === plain.order)) plain.order++;
  if (points.length > 0) {
    const sorted = points.map(({ time, value }) => ({ at: time, value })).sort((a, b) => a.at - b.at);
    found.push({ ...plain, points: sorted });
  }
  const drawn = found.filter((line) => line.points.some(({ value }) => value !== null));
  if (drawn.length > 0 || values.length === 0) return drawn;
  return [{ ...plain, order: 0, isTime: false, points: values.map((value, index) => ({ at: index + 1, value })) }];
}

/** The last value of each part was true until its end, or until now. */
function placesOf({ parts, live }: Pick<SentLine, "parts" | "live">, from: number, now: number): Place[] {
  return parts.flatMap(({ points, to }, index) => {
    const isLast = live && index === parts.length - 1;
    const end = isLast ? Math.max(now, points.at(-1)!.time) : to;
    if (end < from) return [];
    const first = Math.max(0, points.findLastIndex(({ time }) => time <= from));
    const places: Place[] = points.slice(first).map(({ time, value }) => ({ at: Math.max(from, time), value }));
    places.push({ at: end, value: places.at(-1)!.value });
    if (!isLast) places.push({ at: end, value: null });
    return places;
  });
}

/** What it is now, or null if nobody knows. */
export const latestOf = ({ points }: Line): number | null => points.at(-1)?.value ?? null;

/** "Outside 4.5 °C", or only the number if it has no name. */
export function textOf({ name, unit }: Pick<Line, "name" | "unit">, value: number | null): string {
  return [name, value === null ? "–" : numberText(value), value !== null && unit].filter(Boolean).join(" ");
}

/** All places where something changes, for the arrow keys. */
export const stopsOf = (lines: Line[]): number[] =>
  [...new Set(lines.flatMap(({ points }) => points.map(({ at }) => at)))].sort((a, b) => a - b);

/** From the lowest to the highest, with some room if all are the same. */
export function rangeOf(lines: Pick<Line, "points">[], of: "at" | "value"): [number, number] {
  const [low = 0, high = 0] = extent(lines.flatMap(({ points }) => points.flatMap((point) => point[of] ?? [])));
  if (low !== high) return [low, high];
  const room = of === "value" ? Math.max(1, Math.abs(low) * 0.1) : 1;
  return [low - room, high + room];
}

const byPlace = bisector((point: Place) => point.at);

/** The point of a line that is closest, or with steps the one that was true then. */
export function pointAt({ points }: Pick<Line, "points">, at: number, steps: boolean): Place | undefined {
  if (steps) return points[Math.max(0, byPlace.right(points, at) - 1)];
  return points[byPlace.center(points, at)];
}

/** Seconds only matter in a short period, and the date in a long one. */
export function timeText(time: number, length: number): string {
  const date = new Date(time);
  const clock = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
  if (length < 5 * 60_000) return date.toLocaleTimeString(undefined, { ...clock, second: "2-digit" });
  if (length < 36 * 60 * 60_000) return date.toLocaleTimeString(undefined, clock);
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** D3 sees a number of ticks as a wish, and can give twice as many, which would not have room. */
export function fewTicks(ticks: number[], most: number, isTime: boolean): number[] {
  // Parts of a second, or of a place in a list, would all have the same text.
  const whole = ticks.filter((tick) => (isTime ? tick % 1000 === 0 : Number.isInteger(tick)));
  const every = Math.ceil(whole.length / most);
  return whole.filter((_, index) => index % every === 0);
}

/** As many decimals as the values need, and not all that a computer has. */
export const numberText = (value: number): string => String(Number(value.toPrecision(6)));
