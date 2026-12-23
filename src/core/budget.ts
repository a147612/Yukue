import { bigOf, bucketsOf } from './categories.ts';
import { addDays, dayIn, dayOf, dayRange, daysInMonth, isWeekend, monthIndex, monthOf } from './dates.ts';
import { dueIn } from './instalments.ts';
import { ownShare, sum } from './money.ts';
import { inMonth, monthsCovered } from './recurring.ts';
import type { Book, Bucket, Budget, Day, Entry, Month } from './types.ts';

/** The targets for a month: its own, or the latest ones set before it. */
export function budgetFor(budgets: Budget[], m: Month): Budget | undefined {
  return budgets.filter((b) => !b.deleted && b.month <= m).sort((a, b) => b.month.localeCompare(a.month))[0];
}

export interface Summary {
  month: Month;
  income: number;
  fixed: number;
  /** A month's share of what is paid every two months or more, such as insurance and tax. */
  reserve: number;
  travel: number;
  /** What trips took this month. It is paid from the travel fund, so it is not in `spent`. */
  travelSpent: number;
  /** What is left for daily spending once the three above are taken off. */
  daily: number;
  spent: number;
  /** 這個月還能花. Below zero once overspent. */
  remain: number;
  /** 今天可以花 before anything is spent today, and what is left of it now. */
  todayAllowance: number;
  todaySpent: number;
  todayLeft: number;
  /** From today to the end of the month. */
  days: { date: Day; allowance: number }[];
}

export function bucketOf(e: Entry, buckets: Map<string, Bucket>): Bucket {
  return e.bucket ?? buckets.get(e.categoryId) ?? 'daily';
}

const live = (b: Book, m: Month) => b.entries.filter((e) => !e.deleted && monthOf(e.date) === m);

/**
 * How much more a weekend day usually takes than a weekday, from the last 26
 * weeks. Between 1 and 2; 1 until there are four weeks to go by. A day of big
 * purchases counts no more than a day that only 1 in 20 goes above.
 */
export function weekendWeight(b: Book, now: Day): number {
  const buckets = bucketsOf(b.categories);
  const days = dayRange(addDays(now, -182), addDays(now, -1));
  const by = new Map(days.map((d) => [d, 0]));
  for (const e of b.entries) {
    if (e.deleted || e.kind !== 'expense' || !by.has(e.date) || bucketOf(e, buckets) !== 'daily') continue;
    by.set(e.date, by.get(e.date)! + ownShare(e));
  }
  if ([...by.values()].filter((x) => x > 0).length < 28) return 1;
  // Days before the first record say nothing.
  const first = days.findIndex((d) => by.get(d)! > 0), used = days.slice(first);
  const cap = used.map((d) => by.get(d)!).sort((a, b) => a - b)[Math.floor(used.length * 0.95)];
  const mean = (ds: Day[]) => ds.reduce((s, d) => s + Math.min(cap, by.get(d)!), 0) / ds.length;
  const week = mean(used.filter((d) => !isWeekend(d)));
  return week > 0 ? Math.max(1, Math.min(2, mean(used.filter(isWeekend)) / week)) : 1;
}

export function summarize(b: Book, now: Day, weekend = weekendWeight(b, now), m: Month = monthOf(now)): Summary {
  const buckets = bucketsOf(b.categories);
  const target = budgetFor(b.budgets, m);
  const entries = live(b, m);
  const items = b.recurring.filter((r) => !r.deleted);
  const answered = new Set(b.entries.filter((e) => e.recurringId).map((e) => `${e.recurringId} ${e.occurrence}`));
  // Bills that cover several months are paid from the reserve, not from this month.
  const reserved = new Set(items.filter((r) => r.kind === 'expense' && monthsCovered(r) > 1).map((r) => r.id));

  // Planned items: what was recorded, and the usual amount for days still to come.
  // A day that was skipped, or whose record was deleted, costs nothing.
  const planned = (kind: 'expense' | 'income') => items
    .filter((r) => r.kind === kind && !reserved.has(r.id) && (kind === 'income' || r.bucket === 'fixed'))
    .flatMap((r) => [
      ...entries.filter((e) => e.recurringId === r.id).map(ownShare),
      ...inMonth(r, m).filter((d) => !r.skipped?.includes(d) && !answered.has(`${r.id} ${d}`)).map(() => r.amount),
    ]);
  const plannedIds = new Set(items.map((r) => r.id));
  const loose = entries.filter((e) => !e.recurringId || !plannedIds.has(e.recurringId));

  const income = target?.income ?? sum([...planned('income'), ...loose.filter((e) => e.kind === 'income').map((e) => e.amount)]);
  const fixed = sum([
    ...planned('expense'),
    ...loose.filter((e) => e.kind === 'expense' && bucketOf(e, buckets) === 'fixed').map(ownShare),
    ...b.instalments.filter((i) => !i.deleted).map((i) => dueIn(i, m)),
  ]);
  const reserve = Math.round(sum(items
    // Saving up begins one round before the first payment.
    .filter((r) => reserved.has(r.id) && monthIndex(monthOf(r.start)) - monthsCovered(r) < monthIndex(m) && (!r.end || r.end >= `${m}-01`))
    .map((r) => r.amount / monthsCovered(r))));
  const travel = target?.travelFund ?? 0;
  const daily = sum([income, -fixed, -reserve, -travel]);

  const everyday = entries.filter((e) => e.kind === 'expense' && bucketOf(e, buckets) === 'daily' && !reserved.has(e.recurringId ?? ''));
  const spent = sum(everyday.map(ownShare));
  const travelSpent = sum(entries.filter((e) => e.kind === 'expense' && bucketOf(e, buckets) === 'travel').map(ownShare));
  const todaySpent = sum(everyday.filter((e) => e.date === now).map(ownShare));
  const remain = sum([daily, -spent]);

  // What is left is shared out over the days still to come, more to weekends.
  const rest = m === monthOf(now) ? dayRange(now, dayIn(m, 31)) : [];
  const weight = (d: Day) => (isWeekend(d) ? weekend : 1);
  const units = rest.reduce((s, d) => s + weight(d), 0);
  const ahead = everyday.filter((e) => e.date > now).map(ownShare);
  const pool = Math.max(0, sum([remain, todaySpent, ...ahead]));
  const days = rest.map((date) => ({ date, allowance: Math.floor((pool / units) * weight(date)) }));
  const todayAllowance = days[0]?.allowance ?? 0;
  return { month: m, income, fixed, reserve, travel, travelSpent, daily, spent, remain, todayAllowance, todaySpent, todayLeft: sum([todayAllowance, -todaySpent]), days };
}

export interface CategoryUse {
  categoryId: string;
  limit: number;
  spent: number;
  left: number;
  /** Share used, and the share of the month gone by, both from 0 to 1. */
  used: number;
  gone: number;
  pace: 'over' | 'fast' | 'even' | 'slow';
}

/** How each category stands against its target, for categories that have one. A big one includes its small ones. */
export function categoryUse(b: Book, now: Day, m: Month = monthOf(now)): CategoryUse[] {
  const target = budgetFor(b.budgets, m);
  const gone = m < monthOf(now) ? 1 : m > monthOf(now) ? 0 : dayOf(now) / daysInMonth(m);
  const entries = live(b, m).filter((e) => e.kind === 'expense');
  const big = bigOf(b.categories);
  return b.categories
    .filter((c) => !c.deleted && (target?.limits[c.id] ?? 0) > 0)
    .sort((x, y) => x.sortOrder - y.sortOrder)
    .map((c) => {
      const limit = target!.limits[c.id];
      const spent = sum(entries.filter((e) => e.categoryId === c.id || big.get(e.categoryId) === c.id).map(ownShare));
      const used = spent / limit, ahead = used - gone;
      return { categoryId: c.id, limit, spent, left: sum([limit, -spent]), used, gone, pace: used > 1 ? 'over' : ahead > 0.03 ? 'fast' : ahead < -0.03 ? 'slow' : 'even' };
    });
}

export interface SmallUse {
  /** A small category, or the big one itself for what is not sorted further. */
  categoryId: string;
  spent: number;
  count: number;
  /** Share of the big category, from 0 to 1. */
  share: number;
}

/** What a big category went to, largest first. */
export function smallUse(b: Book, bigId: string, m: Month): SmallUse[] {
  const big = bigOf(b.categories);
  const list = live(b, m).filter((e) => e.kind === 'expense' && (big.get(e.categoryId) ?? e.categoryId) === bigId);
  const total = sum(list.map(ownShare));
  return [...Map.groupBy(list, (e) => e.categoryId)]
    .map(([categoryId, xs]) => { const spent = sum(xs.map(ownShare)); return { categoryId, spent, count: xs.length, share: total ? spent / total : 0 }; })
    .sort((x, y) => y.spent - x.spent);
}
