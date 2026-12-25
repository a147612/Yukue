import { bigOf } from './categories.ts';
import { addDays } from './dates.ts';
import { paidOut, sum } from './money.ts';
import { fold } from './text.ts';
import type { Book, Day, Entry, Fronted, Payment } from './types.ts';

// 國外交易手續費. A bank adds it to every purchase abroad, and to one paid in
// 台幣 to a shop abroad, and lists it on a line of its own. An entry holds the
// whole sum in `amount`, since that is what it cost, and says in `fee` how much
// of it was the fee.

/** What banks here usually take, in %. 1 of it goes to the card network. */
export const FEE_RATE = 1.5;

/** In %. 0 for cash, and for a card that takes no fee. */
export const rateOf = (p?: Pick<Payment, 'type' | 'feeRate'>): number => (p?.type === 'card' ? p.feeRate ?? FEE_RATE : 0);

/** On a statement 2,990 has a fee of 44: what is below one 元 is left out. */
export const feeOn = (price: number, rate: number): number => Math.floor(Math.round(price * rate * 1000) / 100_000);

/** The fee inside a sum that holds it already. */
export function feeWithin(total: number, rate: number): number {
  const about = Math.ceil(Math.round((total / (1 + rate / 100)) * 1e6) / 1e6);
  return Math.max(0, feeOn(Math.min(about, total), rate));
}

/** An amount without the fee in it. */
export const price = (e: { amount: number; fee?: number }): number => sum([e.amount, -(e.fee ?? 0)]);
/** What the shop charged the card: the first of the two lines on the statement. */
export const onCard = (e: { amount: number; fee?: number; covered?: number; fronted?: Fronted[] }): number => sum([paidOut(e), -(e.fee ?? 0)]);

/**
 * `typed` with the fee added to it, or taken to be in it already. A fee given
 * by hand counts as it is. `besides` is charged along with it and paid by
 * someone else (公司補助, 幫別人墊), but not the fee on it.
 */
export function charged(typed: number, rate: number, inside: boolean, given?: number, besides = 0): { amount: number; fee: number } {
  const all = sum([typed, besides]), fee = Math.min(given ?? (inside ? feeWithin(all, rate) : feeOn(all, rate)), inside ? typed : Infinity);
  return { amount: inside ? typed : sum([typed, fee]), fee };
}

/** Sold from abroad, also in 台幣. Banks here take the fee on it. */
const SOLD_ABROAD = /^steam(?![a-z])/;

/** Whether to expect a fee: the same thing had one last time, or this is a trip and the last card payment on it had one. */
export function likelyAbroad(b: Pick<Book, 'entries' | 'categories' | 'payments'>, x: { note: string; categoryId: string | null; date: Day }): boolean {
  const cards = new Set(b.payments.filter((p) => p.type === 'card').map((p) => p.id)), big = bigOf(b.categories), name = fold(x.note);
  const onTrip = (id: string | null) => !!id && (big.get(id) ?? id) === 'trip', trip = onTrip(x.categoryId);
  if (!trip && !name) return false;
  let last: Entry | undefined;
  for (const e of b.entries) {
    if (e.deleted || e.kind !== 'expense' || !e.paymentId || !cards.has(e.paymentId) || e.date > x.date) continue;
    if (trip ? !onTrip(e.categoryId) || e.date < addDays(x.date, -7) : fold(e.note) !== name) continue;
    // Too small for a fee, so having none says nothing.
    if (e.fee === undefined && !feeOn(onCard(e), FEE_RATE)) continue;
    const at = (y: Entry) => y.date + (y.time ?? '');
    if (!last || at(e) > at(last) || (at(e) === at(last) && e.createdAt > last.createdAt)) last = e;
  }
  return last ? last.fee !== undefined : !trip && SOLD_ABROAD.test(name);
}
