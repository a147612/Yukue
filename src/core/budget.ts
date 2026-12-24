import { bigOf } from './categories.ts';
import { addDays, addMonths, dayIn, dayOf, dayRange, daysInMonth, isWeekend, monthIndex, monthOf } from './dates.ts';
import { aside, cost, sum } from './money.ts';
import { itemOf, placer, stillDue } from './owner.ts';
import { isOn, monthsCovered, open } from './recurring.ts';
import type { Book, Budget, Day, EntryKind, Month } from './types.ts';

/** The targets for a month: its own, or the latest ones set before it. */
export function budgetFor(budgets: Budget[], m: Month): Budget | undefined {
  return budgets.filter((b) => !b.deleted && b.month <= m).sort((a, b) => b.month.localeCompare(a.month))[0];
}

export interface Summary {
  month: Month;
  income: number;
  /** What everything below is taken off: the total that was set, or else the income. 0 when there is neither. */
  plan: number;
  fixed: number;
  /** A month's share of what is paid every two months or more, such as insurance and tax. */
  reserve: number;
  travel: number;
  /** What the travel fund held already when the month began, below zero after a trip that took more: see travelFund. */
  travelBefore: number;
  /** What trips took this month. It is paid from the travel fund, so it is not in `spent`. */
  travelSpent: number;
  /** 存下來 this month, less what was taken back. It is taken off nothing here: see spare. */
  saving: number;
  /** What is left for daily spending once fixed, reserve and travel are taken off. */
  daily: number;
  spent: number;
  /** 這個月還能花. Below zero once overspent, which is shown as 超支 (see isOver). */
  remain: number;
  /** 今天可以花 before anything is spent today, and what is left of it now. */
  todayAllowance: number;
  todaySpent: number;
  todayLeft: number;
  /** From today to the end of the month. */
  days: { date: Day; allowance: number }[];
}

/** 超支: the month went over what was set. What is left today says nothing then. */
export const isOver = (s: Summary): boolean => s.plan > 0 && Math.round(s.remain) < 0;

/** 收入扣掉預算和存下來: what the month has left, below zero when it takes more than comes in. Null without a total, since the budget is all of the income then. */
export const spare = (b: Book, s: Summary): number | null => (budgetFor(b.budgets, s.month)?.total && s.income > 0 ? sum([s.income, -s.plan, -s.saving]) : null);

const live = (b: Book, m: Month) => b.entries.filter((e) => !e.deleted && monthOf(e.date) === m);

/**
 * How much more a weekend day usually takes than a weekday, from the last 26
 * weeks. Between 1 and 2; 1 until there are four weeks to go by. A day of big
 * purchases counts no more than a day that only 1 in 20 goes above.
 */
export function weekendWeight(b: Book, now: Day): number {
  const place = placer(b);
  const days = dayRange(addDays(now, -182), addDays(now, -1));
  const by = new Map(days.map((d) => [d, 0]));
  for (const e of b.entries) {
    if (e.deleted || e.kind !== 'expense' || !by.has(e.date) || place(e) !== 'daily') continue;
    by.set(e.date, by.get(e.date)! + cost(e));
  }
  if ([...by.values()].filter((x) => x > 0).length < 28) return 1;
  // Days before the first record say nothing.
  const first = days.findIndex((d) => by.get(d)! > 0), used = days.slice(first);
  const cap = used.map((d) => by.get(d)!).sort((a, b) => a - b)[Math.floor(used.length * 0.95)];
  const mean = (ds: Day[]) => ds.reduce((s, d) => s + Math.min(cap, by.get(d)!), 0) / ds.length;
  const week = mean(used.filter((d) => !isWeekend(d)));
  return week > 0 ? Math.max(1, Math.min(2, mean(used.filter(isWeekend)) / week)) : 1;
}

/** The travel fund carries over since this month. Before it, each month stood on its own. */
export const FUND_SINCE: Month = '2027-01';

/** One month of the travel fund: what was put in, what trips took, and what it holds after that. */
export interface FundMonth { month: Month; put: number; spent: number; left: number }

/**
 * 旅遊基金 up to and including month m, oldest first. What is left goes on to
 * the next month, and what a trip took beyond the fund is made up for by the
 * months after it. It begins with the first month that has a fund.
 */
export function travelFund(b: Book, m: Month): FundMonth[] {
  const place = placer(b), first = b.budgets.filter((x) => !x.deleted && x.travelFund > 0).map((x) => x.month).sort()[0] ?? m;
  const since = first > FUND_SINCE ? first : FUND_SINCE, from = since < m ? since : m;
  const spent = Map.groupBy(b.entries.filter((e) => !e.deleted && e.kind === 'expense' && monthOf(e.date) >= from && monthOf(e.date) <= m && place(e) === 'travel'), (e) => monthOf(e.date));
  let left = 0;
  return Array.from({ length: monthIndex(m) - monthIndex(from) + 1 }, (_, i) => addMonths(from, i)).map((month) => {
    const put = budgetFor(b.budgets, month)?.travelFund ?? 0, took = sum((spent.get(month) ?? []).map(cost));
    left = sum([left, put, -took]);
    return { month, put, spent: took, left };
  });
}

export function summarize(b: Book, now: Day, weekend = weekendWeight(b, now), m: Month = monthOf(now)): Summary {
  const place = placer(b);
  const target = budgetFor(b.budgets, m);
  const entries = live(b, m);
  const items = b.recurring.filter((r) => !r.deleted);
  // Bills that cover several months are paid from the reserve, not from this month.
  const reserved = new Set(items.filter((r) => r.kind === 'expense' && monthsCovered(r) > 1).map((r) => r.id));

  // Planned items: what was recorded, and the usual amount for days still to come.
  // A day that was skipped, or whose record was deleted, costs nothing.
  const ahead = open(items, b.entries, `${m}-01`, dayIn(m, 31));
  const planned = (kind: EntryKind) => items
    .filter((r) => r.kind === kind && !reserved.has(r.id) && (kind !== 'expense' || r.bucket === 'fixed'))
    .flatMap((r) => [
      ...entries.filter((e) => e.recurringId === r.id).map(kind === 'saving' ? aside : cost),
      ...ahead.filter((d) => d.item === r).map(() => r.amount),
    ]);
  const plannedIds = new Set(items.map((r) => r.id));
  const loose = entries.filter((e) => (!e.recurringId || !plannedIds.has(e.recurringId)) && !reserved.has(itemOf(b, e) ?? ''));

  const income = target?.income ?? sum([...planned('income'), ...loose.filter((e) => e.kind === 'income').map((e) => e.amount)]);
  const saving = sum([...planned('saving'), ...loose.filter((e) => e.kind === 'saving').map(aside)]);
  const fixed = sum([
    ...planned('expense'),
    ...loose.filter((e) => e.kind === 'expense' && place(e) === 'fixed').map(cost),
    ...b.instalments.filter((i) => !i.deleted).map((i) => stillDue(b, i, m)),
  ]);
  const reserve = Math.round(sum(items
    .filter((r) => reserved.has(r.id) && isOn(r, m))
    .map((r) => r.amount / monthsCovered(r))));
  const { put: travel, spent: travelSpent, left: travelLeft } = travelFund(b, m).at(-1)!;
  const plan = target?.total ?? income;
  const daily = sum([plan, -fixed, -reserve, -travel]);

  const everyday = entries.filter((e) => e.kind === 'expense' && place(e) === 'daily' && !reserved.has(itemOf(b, e) ?? ''));
  const spent = sum(everyday.map(cost));
  const todaySpent = sum(everyday.filter((e) => e.date === now).map(cost));
  const remain = sum([daily, -spent]);

  // What is left is shared out over the days still to come, more to weekends.
  const rest = m === monthOf(now) ? dayRange(now, dayIn(m, 31)) : [];
  const weight = (d: Day) => (isWeekend(d) ? weekend : 1);
  const units = rest.reduce((s, d) => s + weight(d), 0);
  const later = everyday.filter((e) => e.date > now).map(cost);
  const pool = Math.max(0, sum([remain, todaySpent, ...later]));
  const days = rest.map((date) => ({ date, allowance: Math.floor((pool / units) * weight(date)) }));
  const todayAllowance = days[0]?.allowance ?? 0;
  return { month: m, income, plan, fixed, reserve, travel, travelBefore: sum([travelLeft, travelSpent, -travel]), travelSpent, saving, daily, spent, remain, todayAllowance, todaySpent, todayLeft: sum([todayAllowance, -todaySpent]), days };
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

/** How far a target is used up, against how far the month has gone. */
function useOf(categoryId: string, limit: number, spent: number, m: Month, now: Day): CategoryUse {
  const gone = m < monthOf(now) ? 1 : m > monthOf(now) ? 0 : dayOf(now) / daysInMonth(m);
  const used = limit > 0 ? spent / limit : spent > 0 ? 1.01 : 0, ahead = used - gone;
  return { categoryId, limit, spent, left: sum([limit, -spent]), used, gone, pace: used > 1 ? 'over' : ahead > 0.03 ? 'fast' : ahead < -0.03 ? 'slow' : 'even' };
}

/** Daily spending as a whole, for a budget that is one total. */
export const dailyUse = (s: Summary, now: Day): CategoryUse => useOf('', s.daily, s.spent, s.month, now);
/** The travel fund, with what it held before. Trips do not go by the days of a month, so it is never too fast, only over. */
export function travelUse(s: Summary, now: Day): CategoryUse {
  const u = useOf('trip', sum([s.travelBefore, s.travel]), s.travelSpent, s.month, now);
  return u.left < 0 ? { ...u, used: Math.max(1.01, u.used), pace: 'over' } : { ...u, pace: 'even' };
}

/** How each category stands against its target, for categories that have one. A big one includes its small ones. */
export function categoryUse(b: Book, now: Day, m: Month = monthOf(now)): CategoryUse[] {
  const target = budgetFor(b.budgets, m);
  const entries = live(b, m).filter((e) => e.kind === 'expense');
  const big = bigOf(b.categories);
  return b.categories
    .filter((c) => !c.deleted && (target?.limits[c.id] ?? 0) > 0)
    .sort((x, y) => x.sortOrder - y.sortOrder)
    .map((c) => useOf(c.id, target!.limits[c.id], sum(entries.filter((e) => e.categoryId === c.id || big.get(e.categoryId) === c.id).map(cost)), m, now));
}
