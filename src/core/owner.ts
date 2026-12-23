import { bucketsOf } from './categories.ts';
import { addDays, monthOf } from './dates.ts';
import { dueIn } from './instalments.ts';
import { isPayment } from './recurring.ts';
import { fold } from './text.ts';
import type { Book, Bucket, Day, Entry, Instalment, Month } from './types.ts';

// A record from the old app, or one typed by hand, does not say which bill it
// paid. This finds out, so that a bill already in the records is neither
// counted twice nor taken for daily spending.

interface Owners { of: Map<string, { bucket: Bucket; item?: string; plan?: string }>; paid: Set<string> }
/** A book is never changed in place, so what was worked out for one holds. */
const known = new WeakMap<Book, Owners>();

function owners(b: Book): Owners {
  const before = known.get(b);
  if (before) return before;
  const items = b.recurring.filter((r) => !r.deleted && r.kind === 'expense' && r.rule.every !== 'week');
  const plans = b.instalments.filter((i) => !i.deleted);
  const out: Owners = { of: new Map(), paid: new Set() };
  known.set(b, out);
  if (!items.length && !plans.length) return out;
  const loose = b.entries.filter((e) => !e.deleted && e.kind === 'expense' && !e.recurringId);

  // One record for each instalment of a month, one with its name before one that only costs the same.
  for (const i of plans) {
    const name = fold(i.name), near = loose.filter((e) => {
      const due = dueIn(i, monthOf(e.date));
      return due > 0 && Math.abs(e.amount - due) <= Math.max(5, due * 0.02) && (fold(e.note) === name || e.categoryId === i.categoryId);
    });
    for (const e of near.sort((x, y) => +(fold(y.note) === name) - +(fold(x.note) === name))) {
      const key = `${i.id} ${monthOf(e.date)}`;
      if (out.paid.has(key) || out.of.has(e.id)) continue;
      out.paid.add(key);
      out.of.set(e.id, { bucket: 'fixed', plan: i.id });
    }
  }
  for (const e of loose) {
    if (out.of.has(e.id)) continue;
    const r = items.find((x) => isPayment(e, x) && (!x.end || e.date <= addDays(x.end, 31)));
    if (r) out.of.set(e.id, { bucket: r.bucket, item: r.id });
  }
  return out;
}

/** Where an entry's money comes from: what it says itself, the bill it paid, or its category. */
export function placer(b: Book): (e: Entry) => Bucket {
  const { of } = owners(b), buckets = bucketsOf(b.categories);
  return (e) => e.bucket ?? of.get(e.id)?.bucket ?? buckets.get(e.categoryId) ?? 'daily';
}

/** The recurring item an entry paid, made by it or not. */
export const itemOf = (b: Book, e: Entry): string | undefined => e.recurringId ?? owners(b).of.get(e.id)?.item;
/** The recurring item or the instalment plan an entry paid. */
export const billOf = (b: Book, e: Entry): string | undefined => itemOf(b, e) ?? owners(b).of.get(e.id)?.plan;

/**
 * What one writes down oneself. Bills, instalments and whatever goes by the
 * name of a planned item are recorded or asked about by the app, so offering
 * them for a quick tap would only get them recorded twice.
 */
export function byHand(b: Book, now: Day): Entry[] {
  const place = placer(b);
  const planned = new Set([...b.recurring.filter((r) => !r.deleted && (!r.end || r.end >= now)), ...b.instalments.filter((i) => !i.deleted)].map((x) => fold(x.name)));
  return b.entries.filter((e) => !itemOf(b, e) && place(e) !== 'fixed' && !planned.has(fold(e.note)));
}

/** What an instalment adds to month m on top of the records: nothing once the records hold it. */
export const stillDue = (b: Book, i: Instalment, m: Month): number => (owners(b).paid.has(`${i.id} ${m}`) ? 0 : dueIn(i, m));
