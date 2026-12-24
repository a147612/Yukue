import { bucketsOf } from './categories.ts';
import { addDays, addMonths, dayIn, dayOf, daysInMonth, monthIndex, monthOf } from './dates.ts';
import { sum } from './money.ts';
import { dueFor } from './recurring.ts';
import { fold } from './text.ts';
import type { Category, Day, Entry, Recurring, Rule } from './types.ts';

export interface Found {
  /** Empty when it was never given one; the category's name stands in. */
  name: string;
  kind: Entry['kind'];
  categoryId: string;
  amount: number;
  /** Whether the amount is the same nearly every time. */
  steady: boolean;
  rule: Extract<Rule, { every: 'month' }>;
  /** The first and last day it was paid. */
  start: Day;
  lastSeen: Day;
  /** The next one was due well before the records end, and is not there. */
  stopped: boolean;
  times: number;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2; };

/** Days apart within a month, so the 31st and the 1st are neighbours. */
const dayGap = (a: string, b: string) => { const d = Math.abs(dayOf(a) - dayOf(b)); return Math.min(d, 30 - Math.min(d, 30)); };

/**
 * Sorts one category's records into what look like separate bills. A name is
 * enough to tell a bill. In a category for bills, one with no name is matched
 * by its day and amount, since rent is often written down without a note.
 */
function bills(list: Entry[], unnamed: boolean): Entry[][] {
  const groups: { name: string; list: Entry[] }[] = [];
  for (const e of list.toSorted((a, b) => a.date.localeCompare(b.date))) {
    const name = fold(e.note);
    if (!name && !unnamed) continue;
    let best: (typeof groups)[number] | undefined, least = Infinity;
    for (const g of groups) {
      if (name && g.name === name) { best = g; break; }
      if (!unnamed || (name && g.name)) continue;
      const before = g.list.at(-1)!, days = dayGap(before.date, e.date), off = Math.abs(before.amount - e.amount) / before.amount;
      if (monthOf(before.date) === monthOf(e.date) || !((days <= 3 && off <= 0.15) || (days <= 1 && off <= 0.5))) continue;
      if (days * 0.1 + off < least) { least = days * 0.1 + off; best = g; }
    }
    if (!best) groups.push(best = { name, list: [] });
    best.name ||= name;
    best.list.push(e);
  }
  return groups.map((g) => g.list);
}

/**
 * Bills and regular pay in past records: seen at most once a month, one or two
 * months apart most of the time. Those that have stopped are marked. The result
 * is offered as recurring items to confirm, never added without asking.
 */
export function findRecurring(entries: Entry[], categories: Category[], minTimes = 3): Found[] {
  const live = entries.filter((e) => !e.deleted && !e.back);
  const until = live.reduce((d, e) => (e.date > d ? e.date : d), '');
  const isBill = new Map([...bucketsOf(categories)].map(([id, b]) => [id, b === 'fixed']));
  const out: Found[] = [];
  for (const [categoryId, inCategory] of Map.groupBy(live, (e) => e.categoryId)) {
    // Pay is like a bill: often without a name, and not the same sum each month. So is what is put aside.
    const { kind } = inCategory[0], bill = kind !== 'expense' || (isBill.get(categoryId) ?? false);
    for (const all of bills(inCategory, bill)) {
      // A one-off top-up under the same name is not part of the usual amount.
      const middle = median(all.map((e) => e.amount));
      const list = all.filter((e) => e.amount <= middle * 3 && e.amount >= middle / 3);
      const months = [...new Set(list.map((e) => monthIndex(monthOf(e.date))))].sort((a, b) => a - b);
      if (months.length < minTimes || list.length > months.length * 1.2) continue;
      const gaps = months.slice(1).map((m, i) => m - months[i]), interval = median(gaps);
      if (interval !== 1 && interval !== 2) continue;
      if (gaps.filter((g) => g === interval).length / gaps.length < (bill ? 0.6 : 0.75)) continue;
      const amount = median(list.map((e) => e.amount)), day = Math.round(median(list.map((e) => dayOf(e.date))));
      const steady = list.filter((e) => Math.abs(e.amount - amount) <= amount * 0.02).length / list.length >= 0.75;
      // Lunch at the same place every month is a habit, not a bill.
      if (!bill && !(steady && list.every((e) => dayGap(e.date, dayIn(monthOf(e.date), day)) <= 3))) continue;
      const atEnd = list.every((e) => dayOf(e.date) >= daysInMonth(monthOf(e.date)) - 1);
      const rule = { every: 'month' as const, interval, day: atEnd ? 31 : day }, first = list[0].date, lastSeen = list.at(-1)!.date;
      const next = dayIn(addMonths(monthOf(dueFor({ rule, start: lastSeen }, lastSeen)), interval), rule.day);
      // The rounds are counted from the last one, in case an early one was a month off.
      const start = (months.at(-1)! - months[0]) % interval ? `${addMonths(monthOf(first), 1)}-01` : first;
      out.push({
        name: list.findLast((e) => e.note.trim())?.note.trim() ?? '', kind, categoryId, amount, steady,
        rule, start, lastSeen, stopped: until > addDays(next, 10), times: list.length,
      });
    }
  }
  return out.sort((a, b) => +a.stopped - +b.stopped || b.amount / b.rule.interval - a.amount / a.rule.interval);
}

/** Which item stands for which bill that was found: by name, and then, for those left over, by about the same amount. */
export function pairs(items: Recurring[], found: Found[]): Map<Found, Recurring> {
  const out = new Map<Found, Recurring>(), used = new Set<Recurring>();
  const like = [(r: Recurring, f: Found) => fold(r.name) === fold(f.name), (r: Recurring, f: Found) => Math.abs(r.amount - f.amount) <= f.amount * 0.15];
  for (const same of like) {
    for (const f of found) {
      if (out.has(f)) continue;
      const r = items.find((x) => !used.has(x) && x.kind === f.kind && x.categoryId === f.categoryId && same(x, f));
      if (r) { out.set(f, r); used.add(r); }
    }
  }
  return out;
}

/** What the found bills come to in one month, pay left out. */
export const monthlyTotal = (found: Found[]): number => Math.round(sum(found.filter((f) => f.kind === 'expense' && !f.stopped).map((f) => f.amount / f.rule.interval)));
