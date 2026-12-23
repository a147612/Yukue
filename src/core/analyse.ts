import { bucketOf } from './budget.ts';
import { bigOf, bucketsOf } from './categories.ts';
import { addMonths, dayIn, dayOf, monthOf } from './dates.ts';
import { dueIn } from './instalments.ts';
import { ownShare, sum } from './money.ts';
import { fold } from './text.ts';
import type { Book, Bucket, Day, Entry, Month } from './types.ts';

const spending = (b: Book) => b.entries.filter((e) => !e.deleted && e.kind === 'expense');

export type MonthSpent = { month: Month; total: number } & Record<Bucket, number>;

/** What was really spent, month by month, up to and including m. Instalments count in their own months. */
export function spentByMonth(b: Book, m: Month, count = 6): MonthSpent[] {
  const buckets = bucketsOf(b.categories), from = addMonths(m, 1 - count);
  const by = Map.groupBy(spending(b).filter((e) => monthOf(e.date) >= from && monthOf(e.date) <= m), (e) => monthOf(e.date));
  return Array.from({ length: count }, (_, i) => addMonths(from, i)).map((month) => {
    const list = by.get(month) ?? [];
    const of = (k: Bucket) => sum(list.filter((e) => bucketOf(e, buckets) === k).map(ownShare));
    const daily = of('daily'), travel = of('travel');
    const fixed = sum([of('fixed'), ...b.instalments.filter((i) => !i.deleted).map((i) => dueIn(i, month))]);
    return { month, daily, fixed, travel, total: sum([daily, fixed, travel]) };
  });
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
  const big = bigOf(b.categories), buckets = bucketsOf(b.categories);
  const until = m === monthOf(today) ? dayOf(today) : 31;
  const list = spending(b).filter((e) => dayOf(e.date) <= until && bucketOf(e, buckets) === 'daily');
  const before = [1, 2, 3].map((n) => addMonths(m, -n)).filter((x) => b.entries.some((e) => !e.deleted && monthOf(e.date) === x));
  if (!before.length) return [];
  return [...Map.groupBy(list.filter((e) => monthOf(e.date) === m || before.includes(monthOf(e.date))), (e) => big.get(e.categoryId) ?? e.categoryId)]
    .map(([categoryId, xs]) => {
      const now = sum(xs.filter((e) => monthOf(e.date) === m).map(ownShare));
      const usual = Math.round(sum(xs.filter((e) => monthOf(e.date) !== m).map(ownShare)) / before.length);
      return { categoryId, now, usual, diff: sum([now, -usual]) };
    })
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
}

export interface Often { note: string; categoryId: string; count: number; total: number }

/** 最常花的: names written down more than once in a month, most often first. */
export function often(b: Book, m: Month, limit = 5): Often[] {
  return [...Map.groupBy(spending(b).filter((e) => monthOf(e.date) === m && e.note.trim() && e.source !== 'recurring'), (e) => fold(e.note)).values()]
    .map((xs) => ({ note: xs[0].note.trim(), categoryId: xs.at(-1)!.categoryId, count: xs.length, total: sum(xs.map(ownShare)) }))
    .filter((x) => x.count > 1)
    .sort((x, y) => y.count - x.count || y.total - x.total)
    .slice(0, limit);
}

/** What went through each way to pay in a month, before what others owe back. null: not known. */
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

/** What a card's statement should hold, wallets that charge it included. */
export function statement(b: Book, cardId: string, m: Month, day: number): { list: Entry[]; instalments: { id: string; name: string; amount: number }[]; total: number; ticked: number } {
  const [from, to] = statementDays(m, day);
  const ways = new Set([cardId, ...b.payments.filter((p) => p.cardId === cardId).map((p) => p.id)]);
  const list = spending(b).filter((e) => e.paymentId && ways.has(e.paymentId) && e.date >= from && e.date <= to).sort((x, y) => x.date.localeCompare(y.date) || (x.time ?? '').localeCompare(y.time ?? ''));
  const instalments = b.instalments.filter((i) => !i.deleted && ways.has(i.paymentId)).map((i) => ({ id: i.id, name: i.name, amount: dueIn(i, m) })).filter((i) => i.amount > 0);
  const extra = instalments.map((i) => i.amount);
  return { list, instalments, total: sum([...list.map((e) => e.amount), ...extra]), ticked: sum([...list.filter((e) => e.reconciledOn).map((e) => e.amount), ...extra]) };
}
