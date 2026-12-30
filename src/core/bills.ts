import { charged, likelyAbroad, onCard, rateOf } from './abroad.ts';
import { addDays, addMonths, dayIn, dayOf, daysBetween, monthIndex, monthOf } from './dates.ts';
import { sum } from './money.ts';
import { dueFor, isPayment, open } from './recurring.ts';
import { withChanges, type Change } from './rows.ts';
import { fold } from './text.ts';
import type { Book, Day, Entry, Recurring, Rule } from './types.ts';

// 刷卡通知對到固定花費. A bank often tells only the sum of a payment, not the
// shop. A bill is known by its sum and by the day it is due, so such a payment
// is taken for the bill it goes with until someone has looked at it. Once it
// was, the bill is due on the day it was really paid.

/** The bill that a payment may have been. */
export interface Match {
  item: Recurring;
  /** The due day it would answer. */
  due: Day;
  /** Likely enough to write its name down. Otherwise it is only offered. */
  sure: boolean;
}

/** How far from its due day a bill is looked for: once a payment told its real day, and before that. */
const KNOWN = 3, GUESSED = 7;
/** What is paid abroad is never quite the same sum in 台幣. */
const RATE_MOVES = 0.03;
const BACK = 180;
/** Minutes that still count as the same time of day. */
const HOUR = 90;

const isBill = (r: Recurring) => !r.deleted && r.kind === 'expense' && r.rule.every !== 'week';
const goesWith = (e: Entry, r: Recurring) => e.recurringId === r.id || (!!fold(e.note) && isPayment(e, r));
const inSlot = (e: Entry, r: Recurring, due: Day) => e.recurringId === r.id && !!e.occurrence && monthOf(e.occurrence) === monthOf(due);
/** The latest payment of a bill that a message told of and someone looked at. Only that says when it is really charged. */
const lastPaid = (r: Recurring, b: Book, besides: string): Entry | undefined =>
  b.entries.reduce<Entry | undefined>((last, e) => (e.id !== besides && e.notice && !e.check && !e.deleted && e.kind === 'expense' && goesWith(e, r) && (!last || e.date > last.date) ? e : last), undefined);

const minutes = (time: string) => +time.slice(0, 2) * 60 + +time.slice(3);
/** Minutes between two times of day, around midnight too. */
const apart = (a: string, b: string) => { const d = Math.abs(minutes(a) - minutes(b)); return Math.min(d, 1440 - d); };

/** The bills that a payment told of by a message may have been, the likeliest first. */
export function billsFor(e: Entry, b: Book): Match[] {
  const paid = onCard(e);
  if (!e.notice || e.deleted || e.kind !== 'expense' || paid <= 0) return [];
  const found = b.recurring.filter((r) => isBill(r) && (!r.paymentId || !e.paymentId || r.paymentId === e.paymentId)).flatMap((item) => {
    const last = lastPaid(item, b, e.id), usual = [onCard(item), ...(last ? [onCard(last)] : [])];
    const off = (x: number) => Math.min(...usual.map((u) => Math.abs(x - u) / (item.fee === undefined ? 1 : Math.max(1, u * RATE_MOVES))));
    if (off(paid) > 1) return [];
    const due = dueFor(item, e.date), days = Math.abs(daysBetween(due, e.date)), span = last ? KNOWN : GUESSED;
    if (monthOf(due) < monthOf(item.start) || (item.end && due > item.end) || (last && days > GUESSED)) return [];
    const others = b.entries.filter((x) => x.id !== e.id && (inSlot(x, item, due) || (!x.recurringId && goesWith(x, item) && dueFor(item, x.date) === due)));
    if (others.some((x) => x.notice && !x.check && !x.deleted)) return [];
    // What the app wrote down by itself on the due day only stands in for the payment.
    const free = others.every((x) => !x.deleted && !x.notice && x.source === 'recurring' && item.mode === 'auto') && !item.skipped?.some((d) => monthOf(d) === monthOf(due));
    // Lunch may cost as much as a subscription. How often is such a sum paid at this hour? Most of those payments come with a name.
    const often = b.entries.filter((x) => !x.deleted && x.id !== e.id && x.kind === 'expense' && x.source !== 'recurring' && x.date >= addDays(e.date, -BACK) && x.date <= e.date && !goesWith(x, item) && off(onCard(x)) <= 1 && (!e.time || !x.time || apart(e.time, x.time) <= HOUR)).length;
    const sure = free && days <= span && (often * (2 * span + 1)) / BACK < 2 && (!last?.time || !e.time || apart(last.time, e.time) <= HOUR);
    return [{ item, due, sure, far: days / span + off(paid) }];
  });
  return found.sort((x, y) => +y.sure - +x.sure || x.far - y.far).map(({ far: _, ...m }) => m);
}

/** A payment written down as this bill: its name, its category, and the fee and 公司補助 that go with it. */
export function asBill(e: Entry, { item, due }: Pick<Match, 'item' | 'due'>, b: Pick<Book, 'payments'>): Entry {
  const { fee, covered: _, ...rest } = e, paid = onCard(e), covered = item.covered && paid > item.covered ? item.covered : 0;
  const rate = rateOf(b.payments.find((p) => p.id === e.paymentId)), mine = sum([paid, -covered]);
  return {
    ...(e.fronted?.length ? e : { ...rest, ...((item.fee ?? fee) !== undefined && rate > 0 ? charged(mine, rate, false, undefined, covered) : { amount: mine }), ...(covered > 0 && { covered }) }),
    note: item.name, categoryId: item.categoryId, bucket: item.bucket, recurringId: item.id, occurrence: due,
  };
}

/** Named after a bill by the app alone, and not looked at yet. */
export const isGuess = (e: Entry): boolean => !!e.check && !!e.recurringId && !!e.notice && !e.notice.shop;

/** No longer the payment of a bill. What came with the bill goes too, unless it was changed since. */
function loose(e: Entry, was?: Entry): Entry {
  const { recurringId: _, occurrence: __, bucket: ___, ...rest } = e;
  if (!was?.check || e.fronted?.length || e.amount !== was.amount || e.fee !== was.fee || e.covered !== was.covered) return rest;
  const { fee: ____, covered: _____, ...plain } = rest;
  return { ...plain, amount: onCard(e) };
}
/** As the message told it, without the bill it was taken for. */
export const unguessed = (e: Entry): Entry => (isGuess(e) ? { ...loose(e, e), note: '', categoryId: 'other' } : e);

/** The bill with its day where it was really paid, once someone said that this payment was for it. Null when the day was right. */
function moved(item: Recurring, e: Entry, b: Book): { item: Recurring; entry: Entry } | null {
  const { rule } = item, due = e.occurrence!;
  // A known day may be a weekend apart from the one before.
  if (rule.every === 'week' || Math.abs(daysBetween(due, e.date)) <= (lastPaid(item, b, e.id) ? KNOWN : 0)) return null;
  const day = dayOf(e.date), shift = monthIndex(monthOf(e.date)) - monthIndex(monthOf(due));
  const next: Rule = rule.every === 'year' ? { ...rule, month: +e.date.slice(5, 7), day } : { ...rule, day };
  const entry = { ...e, occurrence: e.date }, entries = [...b.entries.filter((x) => x.id !== e.id), entry], from = addDays(e.date, -62);
  const to: Recurring = { ...item, rule: next, ...(shift && rule.every === 'month' && rule.interval > 1 && { start: dayIn(addMonths(monthOf(item.start), shift), dayOf(item.start)) }) };
  // A month that owed nothing by the old day owes nothing by the new one.
  const owed = new Set(open([item], b.entries, from, e.date).map((d) => monthOf(d.date))), extra = open([to], entries, from, addDays(e.date, -1)).map((d) => d.date).filter((d) => !owed.has(monthOf(d)));
  return { entry, item: extra.length ? { ...to, skipped: [...(to.skipped ?? []), ...extra] } : to };
}

/**
 * Everything that changes along with the payments in `changes`. One that is
 * given the name of a bill pays it: what the app wrote down for that month
 * makes way, and the bill moves to the day it was paid once that was looked
 * at. One that is given another name, or deleted, leaves the bill open again.
 */
export function follow(b: Book, changes: Change[]): Change[] {
  if (!changes.some((c) => c.kind === 'entry' && c.rec.notice)) return changes;
  const out = new Map(changes.map((c) => [`${c.kind} ${c.rec.id}`, c]));
  const set = (c: Change) => out.set(`${c.kind} ${c.rec.id}`, c);
  for (const c of changes) {
    if (c.kind !== 'entry' || !c.rec.notice) continue;
    const was = b.entries.find((x) => x.id === c.rec.id), book = withChanges(b, [...out.values()]), items = book.recurring.filter(isBill);
    const gone = !!c.rec.deleted || c.rec.kind !== 'expense', renamed = !!was && fold(was.note) !== fold(c.rec.note);
    let e = c.rec, item = items.find((r) => r.id === e.recurringId);
    if (e.recurringId && (gone || (renamed && fold(e.note) !== fold(item?.name ?? '')))) {
      e = loose(e, was);
      if (!gone && e.fee === undefined && was?.fee !== undefined && likelyAbroad({ ...book, entries: book.entries.filter((x) => x.id !== e.id) }, e)) e = { ...e, ...charged(e.amount, rateOf(book.payments.find((p) => p.id === e.paymentId)), false) };
      set({ kind: 'entry', rec: e });
      item = undefined;
    }
    // What had made way for it comes back.
    const left = !e.recurringId && was?.occurrence ? items.find((r) => r.id === was.recurringId) : undefined, slot = left ? book.entries.filter((x) => x.id !== e.id && inSlot(x, left, was!.occurrence!)) : [];
    if (!slot.some((x) => !x.deleted)) for (const x of slot) if (standsIn(x) && !out.has(`entry ${x.id}`)) { const { deleted: _, ...rec } = x; set({ kind: 'entry', rec }); }
    if (gone) continue;
    if (!e.recurringId && e.note.trim() && (!was || renamed || was.check)) {
      item = items.find((r) => fold(r.name) === fold(e.note) && Math.abs(onCard(e) - onCard(r)) <= onCard(r) / 2);
      const due = item && dueFor(item, e.date);
      if (!item || !due || book.entries.some((x) => x.id !== e.id && x.notice && !x.check && !x.deleted && inSlot(x, item!, due))) continue;
      // A sum that was set by hand stays.
      const told = !was || (was.check && e.amount === was.amount && e.fee === was.fee && e.covered === was.covered);
      e = told ? { ...asBill(e, { item, due }, book), categoryId: e.categoryId } : { ...e, bucket: item.bucket, recurringId: item.id, occurrence: due };
      set({ kind: 'entry', rec: e });
    }
    if (!item || !e.occurrence) continue;
    const to = was?.check && !e.check ? moved(item, e, withChanges(book, [{ kind: 'entry', rec: e }])) : null, taken = [e.occurrence];
    if (to) {
      e = to.entry;
      taken.push(e.occurrence!);
      set({ kind: 'entry', rec: e });
      set({ kind: 'recurring', rec: to.item });
    }
    for (const x of book.entries) if (x.id !== e.id && !x.deleted && taken.some((d) => inSlot(x, item!, d))) {
      if (standsIn(x)) set({ kind: 'entry', rec: { ...x, deleted: true } });
      else if (isGuess(x)) set({ kind: 'entry', rec: unguessed(x) });
    }
  }
  return [...out.values()];
}

/** Written down by the app because the day had come, and not because anything was paid. */
export const standsIn = (e: Entry): boolean => e.source === 'recurring' && !e.notice;
