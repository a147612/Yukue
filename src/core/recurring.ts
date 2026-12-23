import { addDays, dayIn, dayRange, daysBetween, monthIndex, monthOf, weekday, addMonths } from './dates.ts';
import type { Day, Entry, Month, Recurring, Rule } from './types.ts';

/** The days an item falls on between a and b, both included. Skipped days are left in. */
export function occurrences(r: Recurring, a: Day, b: Day): Day[] {
  const from = a > r.start ? a : r.start;
  const to = r.end && r.end < b ? r.end : b;
  if (from > to) return [];
  const { rule } = r;
  if (rule.every === 'week') return dayRange(from, to).filter((d) => rule.weekdays.includes(weekday(d)));
  const out: Day[] = [];
  for (let m = monthOf(from); m <= monthOf(to); m = addMonths(m, 1)) {
    const due = rule.every === 'year'
      ? +m.slice(5, 7) === rule.month
      : (monthIndex(m) - monthIndex(monthOf(r.start))) % rule.interval === 0;
    const d = dayIn(m, rule.day);
    if (due && d >= from && d <= to) out.push(d);
  }
  return out;
}

/** How many months one payment covers. 1 for anything that comes every month or more often. */
export function monthsCovered(r: Recurring): number {
  if (r.rule.every === 'year') return 12;
  return r.rule.every === 'month' ? r.rule.interval : 1;
}

/**
 * Where an item has to start so that the payment on `last` is not asked for
 * again. A bill is seldom paid on its very day, so `last` stands for the due
 * day nearest to it, and the item goes on from the one after that.
 */
export function startAfter(rule: Rule, last: Day): Day {
  if (rule.every === 'week') return addDays(last, 1);
  if (rule.every === 'year') {
    const near = [-1, 0, 1].map((n) => dayIn(`${+last.slice(0, 4) + n}-${String(rule.month).padStart(2, '0')}`, rule.day)).sort((a, b) => Math.abs(daysBetween(a, last)) - Math.abs(daysBetween(b, last)))[0];
    return `${addMonths(monthOf(near), 1)}-01`;
  }
  const near = [-1, 0, 1].map((n) => dayIn(addMonths(monthOf(last), n), rule.day)).sort((a, b) => Math.abs(daysBetween(a, last)) - Math.abs(daysBetween(b, last)))[0];
  return `${addMonths(monthOf(near), rule.interval)}-01`;
}

export interface Due {
  item: Recurring;
  date: Day;
}

const key = (id: string, d: Day) => `${id} ${d}`;

/**
 * What has come due up to today and is not in the book yet, oldest first.
 * `record` can be written at once; `ask` waits for a yes. A deleted entry
 * still counts as answered, so deleting one does not bring it back.
 */
export function due(items: Recurring[], entries: Entry[], now: Day, lookBack = 62): { record: Due[]; ask: Due[] } {
  const have = new Set(entries.filter((e) => e.recurringId && e.occurrence).map((e) => key(e.recurringId!, e.occurrence!)));
  const all = items
    .filter((r) => !r.deleted)
    .flatMap((item) => occurrences(item, addDays(now, -lookBack), now)
      .filter((d) => !have.has(key(item.id, d)) && !item.skipped?.includes(d))
      .map((date) => ({ item, date })))
    .sort((x, y) => x.date.localeCompare(y.date));
  return { record: all.filter((d) => d.item.mode === 'auto'), ask: all.filter((d) => d.item.mode === 'ask') };
}

/**
 * The entry for one occurrence. Its id comes from the item and the day, so a
 * phone and a computer that both record it end up with one entry.
 */
export function entryFor({ item, date }: Due, at: number, amount = item.amount): Entry {
  return {
    id: `rec-${item.id}-${date}`,
    createdAt: at,
    updatedAt: at,
    kind: item.kind,
    date,
    amount,
    categoryId: item.categoryId,
    paymentId: item.paymentId,
    note: item.name,
    source: 'recurring',
    bucket: item.bucket,
    recurringId: item.id,
    occurrence: date,
  };
}

/** 接下來會扣: what is still to come in the next days. */
export function upcoming(items: Recurring[], now: Day, days = 21): Due[] {
  return items
    .filter((r) => !r.deleted && r.kind === 'expense' && r.rule.every !== 'week')
    .flatMap((item) => occurrences(item, addDays(now, 1), addDays(now, days)).map((date) => ({ item, date })))
    .sort((x, y) => x.date.localeCompare(y.date));
}

export const inMonth = (r: Recurring, m: Month): Day[] => occurrences(r, `${m}-01`, dayIn(m, 31));
