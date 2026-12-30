import { asBill, billsFor, standsIn } from './bills.ts';
import { SAVING_NAMES } from './categories.ts';
import { findRecurring, pairs } from './findRecurring.ts';
import { sum } from './money.ts';
import type { AnyRecord, Change, Kind } from './rows.ts';
import { waysOf } from './shops.ts';
import { fold } from './text.ts';
import type { Book, Category, Entry, Payment } from './types.ts';

// Brings records made by an earlier version, or put back from an old backup,
// to how things are kept now. It gives the same result on every device and has
// nothing left to do the second time.

/** Fields that are no longer written. */
type OldEntry = Entry & { lent?: { person: string; amount: number }[] };
type OldPayment = Omit<Payment, 'type'> & { type: Payment['type'] | 'wallet'; cardId?: string };

/** Records from before version 0.2. What was set after that is left as it is. */
const V2 = Date.parse('2026-12-23T18:00Z');

export function tidy(b: Book): Change[] {
  const out = new Map<string, Change>();
  const now = <T extends AnyRecord>(kind: Kind, r: T): T => (out.get(`${kind} ${r.id}`)?.rec as T | undefined) ?? r;
  // One step newer than it was: any edit made elsewhere since then still wins.
  const put = (kind: Kind, was: AnyRecord, rec: object) => out.set(`${kind} ${was.id}`, { kind, rec: { ...rec, updatedAt: was.updatedAt + 1 } } as Change);

  // 支付方式只有現金和信用卡. What went through LINE Pay or Apple Pay was charged to a card.
  const ways = b.payments as OldPayment[], cards = ways.filter((p) => p.type === 'card' && !p.deleted).sort((x, y) => x.sortOrder - y.sortOrder);
  // The two every book began with are known by name, in case only the records of them are left.
  const wallets = new Map(['linepay', 'applepay'].filter((id) => !ways.some((p) => p.id === id)).map((id) => [id, cards[0]]));
  for (const p of ways) if (p.type === 'wallet') wallets.set(p.id, cards.find((c) => c.id === p.cardId) ?? cards[0]);
  if (cards.length) {
    for (const p of ways) if (p.type === 'wallet' && !p.deleted) put('payment', p as AnyRecord, { ...p, deleted: true });
    const move = (kind: Kind, rs: (AnyRecord & { paymentId: string | null })[]) => {
      for (const r of rs) if (r.paymentId && wallets.has(r.paymentId)) put(kind, r, { ...r, paymentId: wallets.get(r.paymentId)!.id });
    };
    move('entry', b.entries);
    move('recurring', b.recurring);
    move('instalment', b.instalments);
  }

  // Only one's own spending is kept: what was paid for someone else comes off the amount.
  for (const e of b.entries as OldEntry[]) {
    if (!e.lent) continue;
    const { lent, ...rest } = now('entry', e) as OldEntry;
    put('entry', e, { ...rest, amount: Math.max(0, sum([e.amount, ...lent!.map((l) => -l.amount)])) });
  }

  // UBER is mostly a meal. What nobody looked at yet was left without a name, or had the company's own.
  for (const e of b.entries) {
    const [mostly, ...rest] = e.check && !e.deleted ? waysOf(e.notice?.shop ?? '') : [];
    if (!mostly || (e.note.trim() && (!waysOf(e.note).length || rest.some((w) => fold(w.note) === fold(e.note))))) continue;
    const at = b.categories.some((c) => c.id === mostly.categoryId && !c.deleted) ? mostly.categoryId : e.categoryId;
    put('entry', e, { ...now('entry', e), note: mostly.note, categoryId: at });
  }

  // A payment that told only its sum is the bill it goes with, as long as nobody looked at it.
  let seen = b;
  for (const e of b.entries) {
    const x = now('entry', e);
    if (!x.check || x.deleted || !x.notice || x.notice.shop || x.note.trim() || x.recurringId) continue;
    const bill = billsFor(x, seen).find((m) => m.sure);
    if (!bill) continue;
    const rec = asBill(x, bill, b);
    put('entry', e, rec);
    seen = { ...seen, entries: seen.entries.map((y) => (y === e ? rec : y)) };
  }
  // A device that heard nothing of the payment writes the bill down on its day. The payment is the one to keep.
  const month = (e: Entry) => `${e.recurringId} ${e.occurrence?.slice(0, 7)}`, told = new Set(seen.entries.filter((e) => e.notice && e.recurringId && !e.deleted).map(month));
  if (told.size) for (const e of b.entries) if (!e.deleted && standsIn(e) && told.has(month(e))) put('entry', e, { ...e, deleted: true });

  // 水電瓦斯不算固定支出: it is never the same sum.
  const utility = b.categories.find((c) => c.id === 'home/utility');
  if (utility && !utility.deleted && !utility.bucket && utility.updatedAt < V2) put('category', utility, { ...utility, bucket: 'daily' });
  for (const r of b.recurring) if (!r.deleted && r.categoryId === 'home/utility' && r.bucket === 'fixed' && r.updatedAt < V2) put('recurring', r, { ...now('recurring', r), deleted: true });

  // Small categories that came later begin empty, right after the one they were part of or are most like. One that was deleted stays away.
  const added: Category[] = [];
  const small = (id: string) => [...b.categories, ...added].find((c) => c.id === id && !c.deleted);
  const add = (id: string, name: string, after: Category | undefined) => {
    if (!after || b.categories.some((c) => c.id === id)) return;
    // Halfway to the next one, which may itself have come later.
    const next = Math.min(after.sortOrder + 1, ...[...b.categories, ...added].map((c) => c.sortOrder).filter((n) => n > after.sortOrder));
    const rec: Category = { id, name, kind: 'expense', parentId: after.parentId, sortOrder: (after.sortOrder + next) / 2, createdAt: after.createdAt, updatedAt: after.createdAt };
    added.push(rec);
    out.set(`category ${id}`, { kind: 'category', rec });
  };
  // 滷味鹹酥雞 is two now. The first keeps the records and the target.
  const both = small('food/snack');
  if (both?.name === '滷味鹹酥雞') put('category', both, { ...both, name: '滷味' });
  if (both?.name === '滷味鹹酥雞' || both?.name === '滷味') add('food/fried', '鹹酥雞', both);
  add('food/ramen', '拉麵', small('food/meal'));
  add('food/bbq', '燒肉', small('food/dine'));
  add('food/night', '夜市小吃', small('food/fried'));
  add('fun/activity', '體驗活動', small('fun/party'));

  // 存下來 came with 0.7. Its categories are a list of their own, so where they stand among the others says nothing.
  const other = b.categories.find((c) => c.id === 'other');
  if (other) SAVING_NAMES.forEach(([id, name], i) => {
    if (!b.categories.some((c) => c.id === id)) out.set(`category ${id}`, { kind: 'category', rec: { id, name, kind: 'saving', sortOrder: 1000 + i, createdAt: other.createdAt, updatedAt: other.createdAt } });
  });

  // 固定收支 found in imported records used to begin after the last of them, and went on even when the bill had stopped.
  const early = b.recurring.filter((r) => !r.deleted && r.createdAt < V2 && r.updatedAt < V2 && r.categoryId !== 'home/utility' && r.rule.every === 'month');
  if (early.length) {
    for (const [f, r] of pairs(early, findRecurring(b.entries.filter((e) => e.source === 'import'), b.categories))) {
      if (r.start <= f.lastSeen) continue;
      put('recurring', r, { ...now('recurring', r), start: f.start, ...(f.stopped && !r.end && { end: f.lastSeen }) });
      if (!f.stopped) continue;
      for (const e of b.entries) if (!e.deleted && e.recurringId === r.id && e.source === 'recurring' && e.updatedAt === 1 && e.date > f.lastSeen) put('entry', e, { ...now('entry', e), deleted: true });
    }
  }
  return [...out.values()];
}
