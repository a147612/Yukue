import type { Day, Month } from './types.ts';

// Days are plain text, and the arithmetic runs in UTC, so a trip to another
// time zone never moves a record to a different day.
const pad = (n: number) => String(n).padStart(2, '0');
const utc = (d: Day) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));

export const monthOf = (d: Day): Month => d.slice(0, 7);
export const dayOf = (d: Day): number => +d.slice(8, 10);
export const weekday = (d: Day): number => new Date(utc(d)).getUTCDay();
export const isWeekend = (d: Day): boolean => weekday(d) % 6 === 0;

export function addDays(d: Day, n: number): Day {
  return new Date(utc(d) + n * 86_400_000).toISOString().slice(0, 10);
}

export const daysBetween = (a: Day, b: Day): number => Math.round((utc(b) - utc(a)) / 86_400_000);

export function monthIndex(m: Month): number {
  return +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1;
}

export function addMonths(m: Month, n: number): Month {
  const i = monthIndex(m) + n;
  return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
}

export function daysInMonth(m: Month): number {
  return new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
}

/** Day 31 of a shorter month is its last day. */
export const dayIn = (m: Month, day: number): Day => `${m}-${pad(Math.min(day, daysInMonth(m)))}`;

/** Every day from a to b, both included. */
export function dayRange(a: Day, b: Day): Day[] {
  const n = daysBetween(a, b);
  return Array.from({ length: Math.max(0, n + 1) }, (_, i) => addDays(a, i));
}

/** Today on this device's own clock. */
export function today(now = new Date()): Day {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
