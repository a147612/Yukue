import { bigOf } from './categories.ts';
import { addMonths, dayIn, dayOf, monthOf } from './dates.ts';
import { cost, sum } from './money.ts';
import { placer, stillDue } from './owner.ts';
import { fold } from './text.ts';
import type { Book, Bucket, Day, Entry, Month } from './types.ts';

const spending = (b: Book) => b.entries.filter((e) => !e.deleted && e.kind === 'expense');

export type MonthSpent = { month: Month; total: number } & Record<Bucket, number>;

/** What was really spent, month by month, up to and including m. Instalments count in their own months. */
export function spentByMonth(b: Book, m: Month, count = 6): MonthSpent[] {
  const place = placer(b), from = addMonths(m, 1 - count);
  const by = Map.groupBy(spending(b).filter((e) => monthOf(e.date) >= from && monthOf(e.date) <= m), (e) => monthOf(e.date));
  return Array.from({ length: count }, (_, i) => addMonths(from, i)).map((month) => {
    const list = by.get(month) ?? [];
    const of = (k: Bucket) => sum(list.filter((e) => place(e) === k).map(cost));
    const daily = of('daily'), travel = of('travel');
    const fixed = sum([of('fixed'), ...b.instalments.filter((i) => !i.deleted).map((i) => stillDue(b, i, month))]);
    return { month, daily, fixed, travel, total: sum([daily, fixed, travel]) };
  });
}

export interface Share {
  /** A big category. */
  id: string;
  spent: number;
  /** Of everything counted here, from 0 to 1. */
  share: number;
  /** What it went to, by small category, largest first. The big one itself stands for what is not sorted further. */
  small: { categoryId: string; spent: number; count: number }[];
  /** Instalments of this month that no record holds yet. */
  plans: { id: string; name: string; amount: number }[];
}

/** 花在哪裡: where a month's money went, largest first. Fixed costs can be left out, since they are the same every month. */
export function shares(b: Book, m: Month, fixed: boolean): Share[] {
  const big = bigOf(b.categories), place = placer(b);
  const list = spending(b).filter((e) => monthOf(e.date) === m && (fixed || place(e) !== 'fixed'));
  const plans = fixed ? b.instalments.filter((i) => !i.deleted).map((i) => ({ id: i.id, name: i.name, amount: stillDue(b, i, m), big: big.get(i.categoryId) ?? i.categoryId })).filter((i) => i.amount > 0) : [];
  const total = sum([...list.map(cost), ...plans.map((i) => i.amount)]);
  const by = Map.groupBy(list, (e) => big.get(e.categoryId) ?? e.categoryId);
  return [...new Set([...by.keys(), ...plans.map((i) => i.big)])].map((id) => {
    const small = [...Map.groupBy(by.get(id) ?? [], (e) => e.categoryId)].map(([categoryId, xs]) => ({ categoryId, spent: sum(xs.map(cost)), count: xs.length })).sort((x, y) => y.spent - x.spent);
    const mine = plans.filter((i) => i.big === id).map(({ big: _, ...i }) => i), spent = sum([...small.map((x) => x.spent), ...mine.map((i) => i.amount)]);
    return { id, spent, share: total ? spent / total : 0, small, plans: mine };
  }).filter((x) => x.spent > 0).sort((x, y) => y.spent - x.spent);
}

export interface Compared {
  categoryId: string;
  now: number;
  /** The mean of the months before, up to the same day of the month. */
  usual: number;
  diff: number;
}

/**
 * 和平常比: each big category in month m against the three months before it.
 * A month still going on is held against the same days of the earlier ones.
 * Fixed costs stay out: they do not change from one day to the next.
 */
export function compare(b: Book, m: Month, today: Day): Compared[] {
  const big = bigOf(b.categories), place = placer(b);
  const until = m === monthOf(today) ? dayOf(today) : 31;
  const list = spending(b).filter((e) => dayOf(e.date) <= until && place(e) === 'daily');
  const before = [1, 2, 3].map((n) => addMonths(m, -n)).filter((x) => b.entries.some((e) => !e.deleted && monthOf(e.date) === x));
  if (!before.length) return [];
  return [...Map.groupBy(list.filter((e) => monthOf(e.date) === m || before.includes(monthOf(e.date))), (e) => big.get(e.categoryId) ?? e.categoryId)]
    .map(([categoryId, xs]) => {
      const now = sum(xs.filter((e) => monthOf(e.date) === m).map(cost));
      const usual = Math.round(sum(xs.filter((e) => monthOf(e.date) !== m).map(cost)) / before.length);
      return { categoryId, now, usual, diff: sum([now, -usual]) };
    })
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
}

export interface Often { note: string; categoryId: string; count: number; total: number }

/** 最常花的: names written down more than once in a month, most often first. */
export function often(b: Book, m: Month, limit = 5): Often[] {
  return [...Map.groupBy(spending(b).filter((e) => monthOf(e.date) === m && e.note.trim() && e.source !== 'recurring'), (e) => fold(e.note)).values()]
    .map((xs) => ({ note: xs[0].note.trim(), categoryId: xs.at(-1)!.categoryId, count: xs.length, total: sum(xs.map(cost)) }))
    .filter((x) => x.count > 1)
    .sort((x, y) => y.count - x.count || y.total - x.total)
    .slice(0, limit);
}

/** What went through each way to pay in a month. null: not known. */
export function byPayment(b: Book, m: Month): { paymentId: string | null; total: number; count: number }[] {
  return [...Map.groupBy(spending(b).filter((e) => monthOf(e.date) === m), (e) => e.paymentId)]
    .map(([paymentId, xs]) => ({ paymentId, total: sum(xs.map((e) => e.amount)), count: xs.length }))
    .sort((x, y) => y.total - x.total);
}

/** The first and last day of the statement that closes in month m, for a card that closes on `day`. */
export function statementDays(m: Month, day: number): [Day, Day] {
  const end = dayIn(m, day), before = dayIn(addMonths(m, -1), day);
  return [new Date(Date.parse(before) + 86_400_000).toISOString().slice(0, 10), end];
}

/** What a card's statement should hold. */
export function statement(b: Book, cardId: string, m: Month, day: number): { list: Entry[]; instalments: { id: string; name: string; amount: number }[]; total: number; ticked: number } {
  const [from, to] = statementDays(m, day);
  const list = spending(b).filter((e) => e.paymentId === cardId && e.date >= from && e.date <= to).sort((x, y) => x.date.localeCompare(y.date) || (x.time ?? '').localeCompare(y.time ?? ''));
  const instalments = b.instalments.filter((i) => !i.deleted && i.paymentId === cardId).map((i) => ({ id: i.id, name: i.name, amount: stillDue(b, i, m) })).filter((i) => i.amount > 0);
  const extra = instalments.map((i) => i.amount);
  return { list, instalments, total: sum([...list.map((e) => e.amount), ...extra]), ticked: sum([...list.filter((e) => e.reconciledOn).map((e) => e.amount), ...extra]) };
}
