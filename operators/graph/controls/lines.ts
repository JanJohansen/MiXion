// What a graph draws, without the drawing, so that it can be tested without a browser.

import { bisector, extent } from "d3-array";

export interface Point {
  time: number;
  value: number;
}
/** There is one today. With several, each has a name and its own colour. */
export interface Line {
  name: string;
  /** Oldest first. `at` is a time, or the place in a list without times. */
  points: { at: number; value: number }[];
  isTime: boolean;
}

export function linesOf({ points, values }: { points: Point[]; values: number[] }): Line[] {
  if (points.length > 0) {
    const sorted = points.map(({ time, value }) => ({ at: time, value })).sort((a, b) => a.at - b.at);
    return [{ name: "", points: sorted, isTime: true }];
  }
  return values.length > 0 ? [{ name: "", points: values.map((value, index) => ({ at: index + 1, value })), isTime: false }] : [];
}

/** From the lowest to the highest, with some room if all are the same. */
export function rangeOf(lines: Line[], of: "at" | "value"): [number, number] {
  const [low = 0, high = 0] = extent(lines.flatMap(({ points }) => points.map((point) => point[of])));
  if (low !== high) return [low, high];
  const room = of === "value" ? Math.max(1, Math.abs(low) * 0.1) : 1;
  return [low - room, high + room];
}

const byPlace = bisector((point: Line["points"][number]) => point.at);

/** The point of a line that is closest, or with steps the one that was true then. */
export function pointAt({ points }: Line, at: number, steps: boolean): Line["points"][number] | undefined {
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
