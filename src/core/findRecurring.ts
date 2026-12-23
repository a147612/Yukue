import { bucketsOf } from './categories.ts';
import { dayIn, dayOf, daysInMonth, monthIndex, monthOf } from './dates.ts';
import { sum } from './money.ts';
import { fold } from './text.ts';
import type { Category, Entry, Rule } from './types.ts';

export interface Found {
  /** Empty when it was never given one; the category's name stands in. */
  name: string;
  kind: Entry['kind'];
  categoryId: string;
  amount: number;
  /** Whether the amount is the same nearly every time. */
  steady: boolean;
  rule: Extract<Rule, { every: 'month' }>;
  lastSeen: string;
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
 * months apart most of the time, and still going. The result is offered as
 * recurring items to confirm, never added without asking.
 */
export function findRecurring(entries: Entry[], categories: Category[], minTimes = 3): Found[] {
  const live = entries.filter((e) => !e.deleted);
  const last = Math.max(...live.map((e) => monthIndex(monthOf(e.date))));
  const isBill = new Map([...bucketsOf(categories)].map(([id, b]) => [id, b === 'fixed']));
  const out: Found[] = [];
  for (const [categoryId, inCategory] of Map.groupBy(live, (e) => e.categoryId)) {
    // Pay is like a bill: often without a name, and not the same sum each month.
    const { kind } = inCategory[0], bill = kind === 'income' || (isBill.get(categoryId) ?? false);
    for (const all of bills(inCategory, bill)) {
      // A one-off top-up under the same name is not part of the usual amount.
      const middle = median(all.map((e) => e.amount));
      const list = all.filter((e) => e.amount <= middle * 3 && e.amount >= middle / 3);
      const months = [...new Set(list.map((e) => monthIndex(monthOf(e.date))))].sort((a, b) => a - b);
      if (months.length < minTimes || list.length > months.length * 1.2) continue;
      const gaps = months.slice(1).map((m, i) => m - months[i]), interval = median(gaps);
      if (interval !== 1 && interval !== 2) continue;
      if (gaps.filter((g) => g === interval).length / gaps.length < (bill ? 0.6 : 0.75)) continue;
      if (last - months.at(-1)! > interval) continue; // stopped
      const amount = median(list.map((e) => e.amount)), day = Math.round(median(list.map((e) => dayOf(e.date))));
      const steady = list.filter((e) => Math.abs(e.amount - amount) <= amount * 0.02).length / list.length >= 0.75;
      // Lunch at the same place every month is a habit, not a bill.
      if (!bill && !(steady && list.every((e) => dayGap(e.date, dayIn(monthOf(e.date), day)) <= 3))) continue;
      const atEnd = list.every((e) => dayOf(e.date) >= daysInMonth(monthOf(e.date)) - 1);
      out.push({
        name: list.findLast((e) => e.note.trim())?.note.trim() ?? '', kind, categoryId, amount, steady,
        rule: { every: 'month', interval, day: atEnd ? 31 : day }, lastSeen: list.at(-1)!.date, times: list.length,
      });
    }
  }
  return out.sort((a, b) => b.amount / b.rule.interval - a.amount / a.rule.interval);
}

/** What the found bills come to in one month, pay left out. */
export const monthlyTotal = (found: Found[]): number => Math.round(sum(found.filter((f) => f.kind === 'expense').map((f) => f.amount / f.rule.interval)));
