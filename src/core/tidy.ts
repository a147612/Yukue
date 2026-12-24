import { findRecurring, pairs } from './findRecurring.ts';
import { sum } from './money.ts';
import type { AnyRecord, Change, Kind } from './rows.ts';
import type { Book, Entry, Payment } from './types.ts';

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

  // 水電瓦斯不算固定支出: it is never the same sum.
  const utility = b.categories.find((c) => c.id === 'home/utility');
  if (utility && !utility.deleted && !utility.bucket && utility.updatedAt < V2) put('category', utility, { ...utility, bucket: 'daily' });
  for (const r of b.recurring) if (!r.deleted && r.categoryId === 'home/utility' && r.bucket === 'fixed' && r.updatedAt < V2) put('recurring', r, { ...now('recurring', r), deleted: true });

  // 滷味鹹酥雞 is two small categories now. The first keeps the records and the target; the second begins empty.
  const both = b.categories.find((c) => c.id === 'food/snack');
  if (both && !both.deleted && (both.name === '滷味鹹酥雞' || both.name === '滷味')) {
    if (both.name !== '滷味') put('category', both, { ...both, name: '滷味' });
    if (!b.categories.some((c) => c.id === 'food/fried')) out.set('category food/fried', { kind: 'category', rec: { id: 'food/fried', name: '鹹酥雞', kind: 'expense', parentId: 'food', sortOrder: both.sortOrder + 0.5, createdAt: both.createdAt, updatedAt: both.createdAt } });
  }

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
