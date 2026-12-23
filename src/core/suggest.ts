import { learned } from './categories.ts';
import { daysBetween, isWeekend } from './dates.ts';
import { fold } from './text.ts';
import type { Day, Entry } from './types.ts';

export interface Suggestion {
  note: string;
  amount: number;
  categoryId: string;
  paymentId: string | null;
  /** Times recorded. */
  count: number;
}

const minutes = (t?: string) => (t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null);

/** The value seen most, the later one on a tie. */
function usual<T>(newestFirst: T[]): T {
  const n = new Map<T, number>();
  for (const x of newestFirst) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].reduce((best, x) => (x[1] > best[1] ? x : best))[0];
}

/**
 * 輸入過的帶出來. With text: names that hold it, those that start with it
 * first. Without: what is usually recorded around this time of day.
 * Something recorded 60 days ago counts half as much as today. The category is
 * the one the name was last given, so correcting it once is enough. Pass the
 * records that `relevant` picks for being on a trip or not.
 */
export function suggest(entries: Entry[], text: string, at: { date: Day; time: string }, limit = 6): Suggestion[] {
  const category = learned(entries);
  const want = fold(text), nowMin = minutes(at.time)!;
  const groups = new Map<string, { list: Entry[]; score: number }>();
  for (const e of entries) {
    if (e.deleted || e.kind !== 'expense' || e.source === 'recurring' || !e.note.trim()) continue;
    const name = fold(e.note);
    if (want && !name.includes(want)) continue;
    const age = Math.max(0, daysBetween(e.date, at.date));
    let score = 0.5 ** (age / 60);
    if (!want) {
      const t = minutes(e.time);
      if (t === null) continue;
      const gap = Math.min(Math.abs(t - nowMin), 1440 - Math.abs(t - nowMin));
      if (gap > 150) continue;
      score *= (1 - gap / 200) * (isWeekend(e.date) === isWeekend(at.date) ? 1 : 0.5);
    } else if (name.startsWith(want)) score *= 3;
    const g = groups.get(name) ?? { list: [], score: 0 };
    g.list.push(e);
    g.score += score;
    groups.set(name, g);
  }
  return [...groups.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ list }) => {
      const recent = list.sort((a, b) => (b.date + (b.time ?? '')).localeCompare(a.date + (a.time ?? ''))).slice(0, 10);
      const paid = recent.filter((e) => e.paymentId !== null).map((e) => e.paymentId);
      return {
        note: recent[0].note.trim(),
        amount: usual(recent.map((e) => e.amount)),
        categoryId: category.get(`expense ${fold(recent[0].note)}`)!,
        paymentId: paid.length ? usual(paid) : null,
        count: list.length,
      };
    });
}
