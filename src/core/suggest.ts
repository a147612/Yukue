import { onCard, price } from './abroad.ts';
import { billsFor } from './bills.ts';
import { bigOf, categoryFor, learned, relevant } from './categories.ts';
import { daysBetween } from './dates.ts';
import { byHand } from './owner.ts';
import { otherWays, type Way, waysOf } from './shops.ts';
import { fold } from './text.ts';
import type { Book, Day, Entry } from './types.ts';

export interface Suggestion {
  note: string;
  /** What to write on the button instead of the name: 是叫車 for Uber. */
  label?: string;
  amount: number;
  /** Of the amount, when it was paid abroad. */
  fee?: number;
  covered?: number;
  categoryId: string;
  paymentId: string | null;
  /** Times recorded. */
  count: number;
}

/** My own part, to offer again. When some of it was for others the fee was not on this alone, and is worked out anew. */
const mine = (e: Entry) => (e.fronted?.length ? price(e) : e.amount);

/** The value seen most, the later one on a tie. */
function usual<T>(newestFirst: T[]): T {
  const n = new Map<T, number>();
  for (const x of newestFirst) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].reduce((best, x) => (x[1] > best[1] ? x : best))[0];
}

/**
 * 輸入過的帶出來. With text: names that hold it, those that start with it
 * first. Without: what is recorded most, whatever the time of day. Something
 * recorded 120 days ago counts half as much as today. The category is
 * the one the name was last given, so correcting it once is enough. Pass the
 * records that `relevant` picks for being on a trip or not. With `fits` only
 * those records are offered.
 */
export function suggest(entries: Entry[], text: string, now: Day, limit = 6, fits?: (e: Entry) => boolean): Suggestion[] {
  const category = learned(entries);
  const want = fold(text);
  const groups = new Map<string, { list: Entry[]; score: number }>();
  for (const e of entries) {
    if (e.deleted || e.kind !== 'expense' || e.source === 'recurring' || !e.note.trim()) continue;
    const name = fold(e.note);
    if (want && !name.includes(want)) continue;
    if (fits && !fits(e)) continue;
    // All of it was for others: nothing to offer.
    if (!want && !mine(e)) continue;
    const age = Math.max(0, daysBetween(e.date, now));
    let score = 0.5 ** (age / 120);
    if (want && name.startsWith(want)) score *= 3;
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
      const own = recent.filter((e) => mine(e)), amount = own.length ? usual(own.map(mine)) : 0, like = own.find((e) => mine(e) === amount), { fee, covered }: Partial<Entry> = like?.fronted?.length ? {} : like ?? {};
      return {
        note: recent[0].note.trim(),
        amount,
        ...(fee !== undefined && { fee, ...(covered && { covered }) }),
        categoryId: category.get(`expense ${fold(recent[0].note)}`)!,
        paymentId: paid.length ? usual(paid) : null,
        count: list.length,
      };
    });
}

/** How what is offered goes with an amount: it cost just that, its price begins like that, or it cost about that. */
export type Fit = 'same' | 'begins' | 'near';

/**
 * 符合金額的, for an amount typed before a name. While it is still being typed
 * nothing may cost just that yet, so what its digits begin comes next, and
 * then what is within a tenth of it. Null when nothing comes close. Prices go
 * without the fee for paying abroad, as they are typed.
 */
export function forAmount(entries: Entry[], typed: number, now: Day, limit = 8): { fit: Fit; list: Suggestion[] } | null {
  const tests: [Fit, (p: number) => boolean][] = [['same', (p) => p === typed], ['begins', (p) => String(p).startsWith(String(typed))], ['near', (p) => Math.abs(p - typed) <= typed / 10]];
  for (const [fit, test] of tests) {
    const list = suggest(entries, '', now, limit, (e) => test(price(e)));
    if (list.length) return { fit, list };
  }
  return null;
}

/** 存到哪裡: what was put aside before, the latest first, and what is planned. */
export function savingNames(book: Book, now: Day, limit = 6): { note: string; categoryId: string }[] {
  const was = book.entries.filter((e) => !e.deleted && e.kind === 'saving' && e.note.trim()).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  const planned = book.recurring.filter((r) => !r.deleted && r.kind === 'saving' && (!r.end || r.end >= now)).map((r) => ({ note: r.name, categoryId: r.categoryId }));
  const by = new Map<string, { note: string; categoryId: string }>();
  for (const { note, categoryId } of [...was, ...planned]) if (!by.has(fold(note))) by.set(fold(note), { note: note.trim(), categoryId });
  return [...by.values()].slice(0, limit);
}

/** 這筆花在哪裡: for a payment that came without a name. A bill of that sum comes first, then what cost the same before, then what is recorded most. Where the shop's name says two things, the other one comes first, and after it only what cost the same and is of their kind. */
export function namesFor(e: Entry, book: Book, now: Day, limit = 6): Suggestion[] {
  const past = relevant(byHand(book, now), book.categories, false).filter((x) => x.id !== e.id && (!x.paymentId || !e.paymentId || x.paymentId === e.paymentId));
  const same = suggest(past, '', now, limit, (x) => onCard(x) === onCard(e)), names = new Set(same.map((s) => fold(s.note)));
  const ways = waysOf(e.notice?.shop ?? '');
  if (ways.length) {
    const at = (w: Way) => categoryFor(w.note, past, book.categories) ?? 'other', big = bigOf(book.categories), kind = (id: string) => big.get(id) ?? id, kinds = ways.map((w) => kind(at(w)));
    const others = otherWays(e).map((w) => ({ note: w.note, label: `是${w.label}`, amount: e.amount, categoryId: at(w), paymentId: e.paymentId, count: 0 }));
    return [...others, ...same.filter((s) => kinds.includes(kind(s.categoryId)) && !ways.some((w) => fold(w.note) === fold(s.note)))].slice(0, limit);
  }
  const bills = billsFor(e, book).slice(0, 2).map(({ item: r }): Suggestion => ({ note: r.name, amount: e.amount, categoryId: r.categoryId, paymentId: e.paymentId, count: 0 }));
  return [...bills, ...same, ...suggest(past, '', now, limit * 2).filter((s) => !names.has(fold(s.note)))].filter((s) => fold(s.note) !== fold(e.note)).slice(0, limit);
}
