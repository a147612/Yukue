import { addDays, dayIn, dayRange, daysBetween, monthIndex, monthOf, weekday, addMonths } from './dates.ts';
import { fold } from './text.ts';
import type { Day, Entry, Month, Recurring } from './types.ts';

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
export function monthsCovered(r: Pick<Recurring, 'rule'>): number {
  if (r.rule.every === 'year') return 12;
  return r.rule.every === 'month' ? r.rule.interval : 1;
}

/** Whether an item takes anything from month m. For what comes less often than monthly, saving up begins one round before the first payment. */
export const isOn = (r: Recurring, m: Month): boolean =>
  !r.deleted && monthIndex(monthOf(r.start)) - monthsCovered(r) < monthIndex(m) && (!r.end || monthOf(r.end) >= m);

/** What a payment looks like that no item made. */
type Bill = Pick<Recurring, 'kind' | 'name' | 'categoryId' | 'amount' | 'rule'>;
/** Whether a record paid this bill: it has its name, or no name but the category and about the sum. A small sum by the name of a yearly bill is something else: a ride, not the membership. */
export function isPayment(e: Entry, r: Bill): boolean {
  if (e.kind !== r.kind || e.recurringId || e.deleted || e.back) return false;
  const name = fold(e.note);
  return name ? name === fold(r.name) && (monthsCovered(r) < 2 || e.amount >= r.amount * 0.5) : e.categoryId === r.categoryId && Math.abs(e.amount - r.amount) <= r.amount * 0.5;
}

/** The due day that a payment was for. Bills are paid late more often than early, so a day early counts as two. */
export function dueFor({ rule, start }: Pick<Recurring, 'rule' | 'start'>, paid: Day): Day {
  if (rule.every === 'week') return paid;
  const round = rule.every === 'year' ? 12 : rule.interval, first = rule.every === 'year' ? rule.month - 1 : monthIndex(monthOf(start));
  const at = monthIndex(monthOf(paid)), off = (((at - first) % round) + round) % round;
  return [-off - round, -off, round - off, 2 * round - off].map((n) => dayIn(addMonths(monthOf(paid), n), rule.day))
    .map((d) => { const late = daysBetween(d, paid); return { d, far: late >= 0 ? late : -2 * late }; })
    .reduce((x, y) => (y.far < x.far ? y : x)).d;
}

export interface Due {
  item: Recurring;
  date: Day;
}

const key = (id: string, d: Day) => `${id} ${d}`;

/** An item is written down from the month it was added: earlier days are in the records already, or were never asked for. */
const TAIPEI = 8 * 3_600_000;
const added = (r: Recurring): Day => `${new Date(r.createdAt + TAIPEI).toISOString().slice(0, 7)}-01`;

/**
 * The days between a and b that are not in the book yet. A deleted entry still
 * counts as answered, so deleting one does not bring it back, and so does a
 * payment that was typed in or imported.
 */
export function open(items: Recurring[], entries: Entry[], a: Day, b: Day): Due[] {
  // What comes once a month is answered for the month, also when its day was moved since.
  const slot = (r: Recurring, d: Day) => key(r.id, r.rule.every === 'week' ? d : monthOf(d));
  const have = new Set(entries.filter((e) => e.recurringId && e.occurrence).flatMap((e) => [key(e.recurringId!, e.occurrence!), key(e.recurringId!, monthOf(e.occurrence!))]));
  const near = entries.filter((e) => e.date >= addDays(a, -45) && e.date <= addDays(b, 45));
  return items.filter((r) => !r.deleted).flatMap((item) => {
    const days = occurrences(item, a > added(item) ? a : added(item), b).filter((d) => !have.has(slot(item, d)) && !item.skipped?.includes(d));
    const paid = new Set(days.length && item.rule.every !== 'week' ? near.filter((e) => isPayment(e, item)).map((e) => dueFor(item, e.date)) : []);
    return days.filter((d) => !paid.has(d)).map((date) => ({ item, date }));
  });
}

/** An item whose day was changed by hand. A month that is answered by the old day is not asked about again by the new one. */
export function movedBy(old: Recurring | undefined, next: Recurring, entries: Entry[], m: Month): Recurring {
  if (!old || next.rule.every === 'week' || JSON.stringify(old.rule) === JSON.stringify(next.rule)) return next;
  const had = inMonth(old, m), left = open([old], entries, `${m}-01`, dayIn(m, 31));
  return had.length && !left.length ? { ...next, skipped: [...new Set([...(next.skipped ?? []), ...inMonth(next, m)])] } : next;
}

/** What has come due up to today, oldest first. `record` can be written at once; `ask` waits for a yes. */
export function due(items: Recurring[], entries: Entry[], now: Day, lookBack = 62): { record: Due[]; ask: Due[] } {
  const all = open(items, entries, addDays(now, -lookBack), now).sort((x, y) => x.date.localeCompare(y.date));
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
    ...(item.fee !== undefined && amount === item.amount && { fee: item.fee, ...(item.covered && { covered: item.covered }) }),
    categoryId: item.categoryId,
    paymentId: item.paymentId,
    note: item.name,
    source: 'recurring',
    bucket: item.bucket,
    recurringId: item.id,
    occurrence: date,
  };
}

/** 接下來會扣: what is still to come in the next days. What is put aside leaves the account too. */
export function upcoming(items: Recurring[], now: Day, days = 21): Due[] {
  return items
    .filter((r) => !r.deleted && r.kind !== 'income' && r.rule.every !== 'week')
    .flatMap((item) => occurrences(item, addDays(now, 1), addDays(now, days)).map((date) => ({ item, date })))
    .sort((x, y) => x.date.localeCompare(y.date));
}

export const inMonth = (r: Recurring, m: Month): Day[] => occurrences(r, `${m}-01`, dayIn(m, 31));
