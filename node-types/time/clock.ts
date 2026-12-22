// What the clock on the wall says, in the time zone of the machine that the flow runs on.

export const DAYS = ["every day", "weekdays", "weekends"] as const;

/** "7", "07:30" and "7.30" as minutes after midnight, and null for what is not a time. */
export function minutesOf(text: string): number | null {
  const [, hours, minutes = "0"] = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*$/.exec(text) ?? [];
  if (hours === undefined || Number(hours) > 23 || Number(minutes) > 59) return null;
  return Number(hours) * 60 + Number(minutes);
}

/**
 * If it is between two times now. A period that goes past midnight belongs to the day that it began
 * on, so the night after Friday is a night on a weekday. Two times that are the same are a whole day.
 */
export function isBetween(now: Date, from: string, to: string, days: (typeof DAYS)[number]): boolean | null {
  const [start, end] = [minutesOf(from), minutesOf(to)];
  if (start === null || end === null) return null;
  const minute = now.getHours() * 60 + now.getMinutes();
  const isOn = (day: number) => days === "every day" || (day % 6 === 0) === (days === "weekends");
  const today = now.getDay();
  if (start < end) return minute >= start && minute < end && isOn(today);
  return (minute >= start && isOn(today)) || (minute < end && isOn((today + 6) % 7));
}

/** Until the next minute begins. */
export const untilNextMinute = (now: number): number => 60_000 - (now % 60_000);
