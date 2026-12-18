// What a line knows: the values of one source, with the times when nobody knew it.

import { isGap, type Item } from "@mixion/sdk";

/** A value is true until the next mark. Null means that nobody knows it from then on. */
export interface Mark {
  time: number;
  value: number | null;
}
export type Point = { time: number; value: number };
/** A piece of a line without a hole in it. Its last value was true until `to`. */
export type Part = { points: Point[]; to: number };

/** Returns false if it tells nothing new. */
export function addMark(marks: Mark[], { time, value }: Mark): boolean {
  const latest = marks.at(-1);
  if (latest?.value === value) return false;
  // The clock of whoever had the history can be ahead of ours.
  if (latest && time <= latest.time) latest.value = value;
  else marks.push({ time, value });
  return true;
}

export function marksOf(items: readonly Item[]): Mark[] {
  const marks: Mark[] = [];
  for (const item of items) {
    if (isGap(item)) addMark(marks, { time: item.from, value: null });
    else addMark(marks, { time: item.time, value: typeof item.value === "number" ? item.value : null });
  }
  return marks;
}

/** The history, and after it what has been seen since. */
export function joinMarks(early: readonly Mark[], seen: readonly Mark[]): Mark[] {
  const marks = [...early];
  const end = early.at(-1)?.time ?? -Infinity;
  for (const mark of seen) if (mark.time > end) addMark(marks, { ...mark });
  return marks;
}

/**
 * What is left of the marks from a time on. If there are more than `most`, each short period only
 * keeps its lowest, its highest and its last value, and where nothing is known.
 */
export function thin(marks: readonly Mark[], from: number, to: number, most: number): Mark[] {
  const first = marks.findLastIndex(({ time }) => time <= from);
  const left = marks.slice(Math.max(0, first)).map((mark) => ({ ...mark, time: Math.max(from, mark.time) }));
  if (left.length <= most) return left;
  const width = ((to - from) * 3) / most;
  const kept: Mark[] = [];
  for (let at = 0; at < left.length; ) {
    const period = Math.floor(left[at]!.time / width);
    let end = at;
    let [low, high] = [at, at];
    for (; end < left.length && Math.floor(left[end]!.time / width) === period; end++) {
      const { value } = left[end]!;
      if (value === null) continue;
      if (value < (left[low]!.value ?? Infinity)) low = end;
      if (value > (left[high]!.value ?? -Infinity)) high = end;
    }
    // The line begins with its first value.
    const chosen = new Set([low, high, end - 1, 0]);
    for (let index = at; index < end; index++) {
      if (chosen.has(index) || left[index]!.value === null) kept.push(left[index]!);
    }
    at = end;
  }
  return kept;
}

export function partsOf(marks: readonly Mark[], now: number): Part[] {
  const parts: Part[] = [];
  let part: Part | null = null;
  for (const { time, value } of marks) {
    if (value === null) {
      if (part) part.to = time;
      part = null;
    } else {
      if (!part) parts.push((part = { points: [], to: now }));
      part.points.push({ time, value });
    }
  }
  return parts;
}
