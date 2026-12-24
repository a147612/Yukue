import { bigOf } from './categories.ts';
import { addMonths, dayIn, dayOf, monthOf } from './dates.ts';
import { aside, cost, frontedIn, paidOut, sum } from './money.ts';
import { billOf, placer, stillDue } from './owner.ts';
import { fold } from './text.ts';
import type { Book, Bucket, Day, Entry, Month } from './types.ts';

const spending = (b: Book) => b.entries.filter((e) => !e.deleted && e.kind === 'expense');

/** A month (2026-12) or a whole year (2026): what the dates in it begin with. */
export type Period = string;
const spentIn = (b: Book, p: Period) => spending(b).filter((e) => e.date.startsWith(p));

/** The months of a period, as far as `until`: instalments of a year that are still to come are not spent yet. */
export const monthsOf = (p: Period, until: Month = '9999-12'): Month[] =>
  (p.length > 4 ? [p] : Array.from({ length: 12 }, (_, i) => addMonths(`${p}-01`, i))).filter((m) => m <= until);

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
  /** Instalments that no record holds. */
  plans: { id: string; name: string; amount: number }[];
}

/** What the instalments took in a period on top of the records. */
const unrecorded = (b: Book, p: Period, until?: Month) => {
  const months = monthsOf(p, until);
  return b.instalments.filter((i) => !i.deleted)
    .map((i) => { const due = months.map((m) => stillDue(b, i, m)).filter((n) => n > 0); return { plan: i, amount: sum(due), count: due.length }; })
    .filter((x) => x.count > 0);
};

/** 花在哪裡: where the money of a month or a year went, largest first. Fixed costs can be left out, since they are the same every month. */
export function shares(b: Book, p: Period, fixed: boolean, until?: Month): Share[] {
  const big = bigOf(b.categories), place = placer(b);
  const list = spentIn(b, p).filter((e) => fixed || place(e) !== 'fixed');
  const plans = fixed ? unrecorded(b, p, until).map(({ plan: i, amount }) => ({ id: i.id, name: i.name, amount, big: big.get(i.categoryId) ?? i.categoryId })) : [];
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
  /** What it is held against: the mean of the months before, up to the same day, or the year before. */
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

/**
 * The days on which a year can be held against the one before it, as MM-DD: no
 * further than today, and not from before the first record. Null when the year
 * before has no records.
 */
export function sameDays(b: Book, year: Period, today: Day): [string, string] | null {
  const last = String(+year - 1), first = b.entries.reduce((d, e) => (!e.deleted && e.date < d ? e.date : d), '9999');
  const from = first < last ? '01-01' : first.slice(5), to = today.startsWith(year) ? today.slice(5) : '12-31';
  return first.slice(0, 4) <= last && from <= to ? [from, to] : null;
}

/** Each big category in a year against the same days of the year before. Fixed costs stay out here too. */
export function compareYears(b: Book, year: Period, today: Day): Compared[] {
  const span = sameDays(b, year, today), last = String(+year - 1), big = bigOf(b.categories), place = placer(b);
  if (!span) return [];
  const list = spending(b).filter((e) => (e.date.startsWith(year) || e.date.startsWith(last)) && e.date.slice(5) >= span[0] && e.date.slice(5) <= span[1] && place(e) === 'daily');
  return [...Map.groupBy(list, (e) => big.get(e.categoryId) ?? e.categoryId)]
    .map(([categoryId, xs]) => {
      const now = sum(xs.filter((e) => e.date.startsWith(year)).map(cost)), usual = sum(xs.filter((e) => e.date.startsWith(last)).map(cost));
      return { categoryId, now, usual, diff: sum([now, -usual]) };
    })
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
}

export interface FixedCost { id: string; name: string; categoryId: string; count: number; total: number }

/** 固定花費 over a period as it was paid: each bill and instalment plan with all its payments, largest first. */
export function fixedCosts(b: Book, p: Period, until?: Month): FixedCost[] {
  const place = placer(b), bills = new Map([...b.recurring, ...b.instalments].map((x) => [x.id, x]));
  const paid = spentIn(b, p).filter((e) => place(e) === 'fixed').map((e) => {
    const bill = bills.get(billOf(b, e) ?? ''), name = bill?.name ?? e.note.trim();
    return { id: bill?.id ?? (fold(name) || e.categoryId), name, categoryId: bill?.categoryId ?? e.categoryId, count: 1, total: cost(e) };
  });
  const due = unrecorded(b, p, until).map(({ plan: i, amount, count }) => ({ id: i.id, name: i.name, categoryId: i.categoryId, count, total: amount }));
  return [...Map.groupBy([...paid, ...due], (x) => x.id).values()]
    .map((xs) => ({ ...xs[0], count: sum(xs.map((x) => x.count)), total: sum(xs.map((x) => x.total)) }))
    .sort((x, y) => y.total - x.total);
}

export interface Often { note: string; categoryId: string; count: number; total: number }

/** 最常花的: names written down more than once in a month or a year, most often first. */
export function often(b: Book, p: Period, limit = 5): Often[] {
  return [...Map.groupBy(spentIn(b, p).filter((e) => e.note.trim() && e.source !== 'recurring' && e.amount), (e) => fold(e.note)).values()]
    .map((xs) => ({ note: xs[0].note.trim(), categoryId: xs.at(-1)!.categoryId, count: xs.length, total: sum(xs.map(cost)) }))
    .filter((x) => x.count > 1)
    .sort((x, y) => y.count - x.count || y.total - x.total)
    .slice(0, limit);
}

/** 幫別人墊 in a month or a year: how much, and in how many payments. None of it is in the spending. */
export function frontedOver(b: Book, p: Period): { total: number; count: number } {
  const list = spentIn(b, p).filter((e) => e.fronted?.length);
  return { total: sum(list.map(frontedIn)), count: list.length };
}

export interface Saved {
  /** What was put aside, what was taken back, and the difference. */
  put: number;
  back: number;
  net: number;
  /** Of what came in, from 0 up. Null when nothing came in or nothing is left of it. */
  share: number | null;
  /** The first month that has any, when that is later than the first of the period: income before it is left out of the share. */
  since: Month | null;
  items: { name: string; categoryId: string; count: number; put: number; back: number; net: number }[];
}

/** 存下來 in a month or a year. */
export function savedOver(b: Book, p: Period): Saved {
  const all = b.entries.filter((e) => !e.deleted && e.kind === 'saving'), list = all.filter((e) => e.date.startsWith(p));
  const totals = (xs: Entry[]) => ({ put: sum(xs.filter((e) => !e.back).map(cost)), back: sum(xs.filter((e) => e.back).map(cost)), net: sum(xs.map(aside)) });
  const start = all.reduce((m, e) => (monthOf(e.date) < m ? monthOf(e.date) : m), '9999-12'), since = start.startsWith(p) && start > monthsOf(p)[0] ? start : null;
  const income = sum(b.entries.filter((e) => !e.deleted && e.kind === 'income' && e.date.startsWith(p) && e.date >= start).map(cost)), sums = totals(list);
  const items = [...Map.groupBy(list, (e) => fold(e.note) || e.categoryId).values()]
    .map((xs) => ({ name: xs.at(-1)!.note.trim(), categoryId: xs.at(-1)!.categoryId, count: xs.length, ...totals(xs) }))
    .sort((x, y) => y.net - x.net);
  return { ...sums, share: income > 0 && sums.net > 0 ? sums.net / income : null, since, items };
}

/** What went through each way to pay in a month or a year. null: not known. */
export function byPayment(b: Book, p: Period): { paymentId: string | null; total: number; count: number }[] {
  return [...Map.groupBy(spentIn(b, p), (e) => e.paymentId)]
    .map(([paymentId, xs]) => ({ paymentId, total: sum(xs.map((e) => e.amount)), count: xs.length }))
    .sort((x, y) => y.total - x.total);
}

/** The first and last day of the statement that closes in month m, for a card that closes on `day`. */
export function statementDays(m: Month, day: number): [Day, Day] {
  const end = dayIn(m, day), before = dayIn(addMonths(m, -1), day);
  return [new Date(Date.parse(before) + 86_400_000).toISOString().slice(0, 10), end];
}

/** What a card's statement should hold, with what someone else pays for: the bank does not know about that. */
export function statement(b: Book, cardId: string, m: Month, day: number): { list: Entry[]; instalments: { id: string; name: string; amount: number }[]; total: number; ticked: number } {
  const [from, to] = statementDays(m, day);
  const list = spending(b).filter((e) => e.paymentId === cardId && e.date >= from && e.date <= to).sort((x, y) => x.date.localeCompare(y.date) || (x.time ?? '').localeCompare(y.time ?? ''));
  const instalments = b.instalments.filter((i) => !i.deleted && i.paymentId === cardId).map((i) => ({ id: i.id, name: i.name, amount: stillDue(b, i, m) })).filter((i) => i.amount > 0);
  const extra = instalments.map((i) => i.amount);
  return { list, instalments, total: sum([...list.map(paidOut), ...extra]), ticked: sum([...list.filter((e) => e.reconciledOn).map(paidOut), ...extra]) };
}
